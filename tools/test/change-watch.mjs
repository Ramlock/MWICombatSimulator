// Test: the change watch (tools/watch/change-watch.mjs), with a fake git and a fake web: no network, no relay, no private data.
// Reading the bundle (patch note, hrid sets, combat zones only, a brace inside a name, an unreadable bundle); a first run fires with the whole picture
// and is normal (the live server is new); the same world again is quiet; a new upstream commit alone fires held and names its data files; a new test
// build fires held with what was added and the gap against the fork; a failed read fires once, is quiet while it lasts and is cleared on recovery;
// a commit no longer pending leaves the seen list; live is compared with a map's live copy where there is one, else with data/.
// Usage: node tools/test/change-watch.mjs        Exit code 0 on pass, 1 on fail.
import { readBundle, bundleName, check, brt } from '../watch/change-watch.mjs';

let fails = 0;
const ok = (cond, name, extra = '') => { console.log(`${cond ? 'ok' : 'FAIL'} ${name}${cond ? '' : ' ' + extra}`); if (!cond) fails++; };

const names = (items, monsters, abilities, actions, note = '17905572e5') =>
    `var a=1;xa={patchNotes:[{timestamp:${note},shouldTranslate:!0},{timestamp:17867124e5}]};var en={itemNames:${JSON.stringify(Object.fromEntries(items.map((k) => [k, 'N {x}'])))},monsterNames:${JSON.stringify(Object.fromEntries(monsters.map((k) => [k, 'M'])))},abilityNames:${JSON.stringify(Object.fromEntries(abilities.map((k) => [k, 'A'])))},actionNames:${JSON.stringify(Object.fromEntries(actions.map((k) => [k, 'Z'])))},skillNames:{}};`;
const page = (hash) => `<html><script src="/static/js/2.aa.chunk.js"></script><script src="/static/js/main.${hash}.chunk.js"></script></html>`;

// ---- readBundle ----
{
    const r = readBundle(names(['/items/coin', '/items/a'], ['/monsters/fly'], ['/abilities/poke'], ['/actions/combat/fly', '/actions/milking/cow']));
    ok(r.patchNote === 1790557200000, 'reads the newest patch note', r.patchNote);
    ok(JSON.stringify(r.sets.itemNames) === '["/items/a","/items/coin"]', 'reads item hrids past a brace inside a name', JSON.stringify(r.sets.itemNames));
    ok(JSON.stringify(r.sets.actionNames) === '["/actions/combat/fly"]', 'keeps combat zones only', JSON.stringify(r.sets.actionNames));
    ok(r.unread.length === 0, 'nothing unread', r.unread);
    const junk = readBundle('function(){return 1}');
    ok(junk.patchNote === null && junk.unread.length === 5, 'an unrecognised bundle names every part unread', junk.unread);
    ok(bundleName(page('8add56c3')) === 'main.8add56c3.chunk.js', 'names the main bundle, not the vendor one');
    ok(brt(Date.UTC(2026, 11, 16, 3, 12)) === '2026-12-16 00:12 BRT', 'BRT time');
}

// ---- A fake world ----
function world() {
    const w = {
        pages: { live: 'aa01', test: 'bb01' },
        bundles: {
            aa01: names(['/items/coin'], ['/monsters/fly'], ['/abilities/poke'], ['/actions/combat/fly']),
            bb01: names(['/items/coin', '/items/star'], ['/monsters/fly'], ['/abilities/poke'], ['/actions/combat/fly']),
        },
        fork: { // origin/main: data/live/ and data/
            'src/combatsimulator/data/live/': { itemDetailMap: ['/items/coin'], combatMonsterDetailMap: ['/monsters/fly'], abilityDetailMap: ['/abilities/poke'], actionDetailMap: ['/actions/combat/fly', '/actions/milking/cow'] },
            'src/combatsimulator/data/': { itemDetailMap: ['/items/coin', '/items/old_belt'], combatMonsterDetailMap: ['/monsters/fly'], abilityDetailMap: ['/abilities/poke'], actionDetailMap: ['/actions/combat/fly'] },
        },
        upstream: { 'upstream/testing': [{ sha: 'a'.repeat(40), date: '2026-12-14', subject: 'fix Test', files: ['src/combatsimulator/data/itemDetailMap.json', 'src/main.js', 'README.md'] }], 'upstream/main': [] },
        fetchFails: null,
        clock: Date.UTC(2026, 11, 16, 3, 0),
    };
    const all = () => Object.values(w.upstream).flat();
    w.deps = {
        now: () => w.clock,
        fetchText: async (url) => {
            if (w.fetchFails && url.includes(w.fetchFails)) throw new Error(`${url}: HTTP 503`);
            const server = url.includes('test.') ? 'test' : 'live';
            const m = /main\.(\w+)\.chunk\.js$/.exec(url);
            return m ? w.bundles[m[1]] : page(w.pages[server]);
        },
        git: (args) => {
            if (args[0] === 'fetch') return '';
            if (args[0] === 'for-each-ref') return ['upstream\tupstream/main', ...Object.keys(w.upstream).map((r) => `${r}\t`)].join('\n') + '\n';
            if (args[0] === 'log') { const ref = args.at(-1).split('...')[1]; return w.upstream[ref].map((c) => `${c.sha}\t${c.date}\t${c.subject}`).join('\n') + '\n'; }
            if (args[0] === 'show' && args[1] === '--name-only') return all().find((c) => c.sha === args[3]).files.join('\n') + '\n';
            if (args[0] === 'ls-tree') { const p = args.at(-1), dir = p.slice(0, p.lastIndexOf('/') + 1); return w.fork[dir]?.[p.slice(dir.length, -5)] ? p + '\n' : ''; }
            if (args[0] === 'show') { const p = args[1].replace('origin/main:', ''); const dir = p.slice(0, p.lastIndexOf('/') + 1), map = p.slice(dir.length, -5); if (!w.fork[dir]?.[map]) throw new Error(`path '${p}' does not exist in 'origin/main'`); return JSON.stringify(Object.fromEntries(w.fork[dir][map].map((k) => [k, {}]))); }
            throw new Error('unexpected git ' + args.join(' '));
        },
    };
    return w;
}

// ---- Runs ----
const w = world();
let r = await check({}, w.deps);
ok(r.fire && !r.held, 'first run fires, normal (the live server is new)', JSON.stringify({ fire: r.fire, held: r.held }));
ok(r.body.includes('fix Test') && r.body.includes('`src/combatsimulator/data/itemDetailMap.json`') && r.body.includes('`src/main.js`') && r.body.includes('Files outside `src/`: 1, in `README.md`'), 'names the commit, its data file, its other src file, and counts the rest', r.body);
ok(r.body.includes('items in the game, not in the fork: 1: `/items/star`') && r.body.includes('items in the fork, not in the game: 1: `/items/old_belt`'), 'test server gap against the fork, both ways', r.body);
ok(/Live server[^#]*the same items, monsters, abilities and combat zones/.test(r.body), 'live server matches the fork (non-combat actions ignored)', r.body);
ok(r.body.includes('{now}') && r.body.includes('first run'), 'stamped by the relay at send, says first run');
ok(r.body.includes('cannot see them'), 'a message with a client build says stats are not visible');

let s = r.next;
w.clock += 3 * 3600e3;
r = await check(s, w.deps);
ok(!r.fire && r.body === null, 'the same world again is quiet', r.body);
ok(r.log.some((l) => l.includes('unchanged')), 'a quiet run still logs what it saw');
s = r.next;

w.upstream['upstream/testing'].push({ sha: 'b'.repeat(40), date: '2026-12-15', subject: 'update Test', files: ['src/combatsimulator/data/combatMonsterDetailMap.json'] });
r = await check(s, w.deps);
ok(r.fire && r.held, 'a new upstream commit alone fires held');
ok(!r.body.includes('client build'), 'an upstream-only message has no client-build note', r.body);
ok(r.body.includes('1 new, 2 not in the fork') && r.body.includes('`bbbbbbb`') && !r.body.includes('`aaaaaaa`'), 'only the new commit is listed', r.body);
s = r.next;

w.pages.test = 'bb02';
w.bundles.bb02 = names(['/items/coin', '/items/star'], ['/monsters/fly', '/monsters/gemini'], ['/abilities/poke'], ['/actions/combat/fly', '/actions/combat/constellation'], '17910000e5');
r = await check(s, w.deps);
ok(r.fire && r.held, 'a new test build fires held');
ok(r.body.includes('`main.bb01.chunk.js` -> `main.bb02.chunk.js`') && r.body.includes('monsters since last run: 1 added (`/monsters/gemini`)') && r.body.includes('combat zones in the game, not in the fork: 1: `/actions/combat/constellation`'), 'names the build, what was added and the new gap', r.body);
ok(r.body.includes('Newest patch note: ') && r.body.includes('(was 2026-09-27 22:00 BRT)'), 'a moved patch note is named with the old one', r.body);
ok(!r.body.includes('Live server'), 'the unchanged live server is not in the message');
s = r.next;

w.pages.live = 'aa02';
w.bundles.aa02 = w.bundles.aa01;
r = await check(s, w.deps);
ok(r.fire && !r.held && r.body.includes('Newest patch note unchanged'), 'a new live build fires normal, even with no hrid change');
s = r.next;

w.fetchFails = 'test.';
r = await check(s, w.deps);
ok(r.fire && r.held && r.body.includes('Could not read: test server') && r.body.includes('HTTP 503'), 'a failed read fires once, held', r.body);
s = r.next;
r = await check(s, w.deps);
ok(!r.fire && r.log.some((l) => l.includes('HTTP 503')), 'the same failure again is quiet, and logged');
s = r.next;
w.fetchFails = null;
r = await check(s, w.deps);
ok(!r.fire && !('test server' in r.next.failing), 'recovery is quiet and clears the failure');
s = r.next;

w.upstream['upstream/testing'] = [];
r = await check(s, w.deps);
ok(!r.fire && r.next.upstreamSeen.length === 0, 'commits no longer pending (merged) leave the seen list');

// ---- The live server's maps: the live copy where there is one, else data/ (dataSet.js MAP_PAIRS; tools/whatif/gameData.mjs reads them the same way) ----
{
    const LIVE = 'src/combatsimulator/data/live/', DATA = 'src/combatsimulator/data/';
    const none = world(); delete none.fork[LIVE]; none.fork[DATA].itemDetailMap = ['/items/coin'];
    let b = (await check({}, none.deps)).body;
    ok(/Live server[^#]*the same items, monsters, abilities and combat zones/.test(b) && !b.includes('could not be read'), 'no live copy at all: live is compared with data/', b);
    ok(/Live server[^#]*Against the fork's `src\/combatsimulator\/data\/` on origin\/main/.test(b), 'the message names the folder that was read', b);
    const one = world(); one.fork[LIVE] = { itemDetailMap: ['/items/coin', '/items/live_only'] };
    b = (await check({}, one.deps)).body.split('## Test server')[0].split('## Live server')[1];
    ok(b.includes('items in the fork, not in the game: 1: `/items/live_only`') && !b.includes('/items/old_belt') && !b.includes('could not be read'), 'one live copy: that map from it, the others from data/', b);
    ok(b.includes('`src/combatsimulator/data/live/` and `src/combatsimulator/data/`'), 'the message names both folders', b);
    const broken = world(), git = broken.deps.git; broken.deps.git = (args) => { if (args[0] === 'ls-tree') throw new Error('git ls-tree: bad object'); return git(args); };
    b = (await check({}, broken.deps)).body;
    ok(b.includes('could not be read (git ls-tree: bad object)'), 'a failed look for the live copy is told, not taken as none', b);
}

console.log(fails ? `${fails} failed` : 'all passed');
process.exitCode = fails ? 1 : 0;
