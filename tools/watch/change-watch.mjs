// Change watch: tells a session when upstream or the game moved, so a change that can make the simulator wrong is known before a player meets it.
// Each run compares
//   (1) upstream: after `git fetch upstream origin`, every upstream/* branch's commits not in origin/main (cherry-pick aware); a commit not reported
//       before fires;
//   (2) the game, per server (live, test), read without a login: the page names its client bundle static/js/main.<hash>.chunk.js; an unchanged hash
//       fetches nothing more. A new hash fires: the bundle is downloaded and its newest patch-note timestamp and its English name bundle's hrid sets
//       (items, monsters, abilities, combat zones) are read and compared with the last run and with the fork's own data on origin/main (live ->
//       a map's live copy in src/combatsimulator/data/live/ where there is one, else src/combatsimulator/data/; test -> src/combatsimulator/data/, as
//       dataSet.js and tools/whatif/gameData.mjs read them). Stats of an existing entry are not visible:
//       the game sends its data maps only over the logged-in connection.
// A fire writes one message and sends it with the relay named in the settings; a change on the live server sends it normally, any other change
// (upstream, test server, a failed read) is sent held (--with-next-turn). State is saved only after the send worked, so a failed send is retried.
// Nothing moved: no message, one log line. Every log line has a timestamp.
// Usage: node tools/watch/change-watch.mjs --config <settings.json> [--report-file <path>]
//   --report-file: write the message to that file instead of sending it, and save the state (a baseline run).
// The settings file (private, never in this repo): { "relay": <relay exe>, "recipient": <session title>, "from": <this watch's title>,
//   "task": <optional task id> }; state.json, watch.log and outbox/ sit beside it. Docs: docs/codebase/change-watch.md.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SERVERS = [
    { name: 'live', url: 'https://www.milkywayidle.com/' },
    { name: 'test', url: 'https://test.milkywayidle.com/' },
];
const DATA = 'src/combatsimulator/data/';
// Name-bundle section -> the fork's map it is compared with, and the hrid prefix kept from each (combat zones only: the simulator's actions).
export const SECTIONS = [
    { section: 'itemNames', map: 'itemDetailMap', prefix: '/items/', label: 'items' },
    { section: 'monsterNames', map: 'combatMonsterDetailMap', prefix: '/monsters/', label: 'monsters' },
    { section: 'abilityNames', map: 'abilityDetailMap', prefix: '/abilities/', label: 'abilities' },
    { section: 'actionNames', map: 'actionDetailMap', prefix: '/actions/combat/', label: 'combat zones' },
];
export const MAX_LINES = 40;   // per list in a message; the rest is counted
const USER_AGENT = 'Mozilla/5.0 (compatible; change-watch)';

const pad = (n) => String(n).padStart(2, '0');
// A time as São Paulo time (UTC-3, no DST): "2026-12-16 00:12 BRT".
export const brt = (ms) => { const d = new Date(ms - 3 * 3600e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} BRT`; };
const stamp = (ms) => brt(ms).replace(' BRT', `:${pad(new Date(ms).getUTCSeconds())}`);

// ---- Reading the game's page and bundle ----
export function bundleName(html) {
    const m = /static\/js\/(main\.[0-9a-f]+\.chunk\.js)/.exec(html);
    return m ? m[1] : null;
}
// The object literal that follows `key:{` (string-aware brace match), or null.
function objectAfter(text, key) {
    const at = text.indexOf(key + ':{');
    if (at < 0) return null;
    let depth = 0, quote = null;
    for (let i = at + key.length + 1; i < text.length; i++) {
        const c = text[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
        if (c === '"' || c === "'" || c === '`') quote = c;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return text.slice(at + key.length + 1, i + 1);
    }
    return null;
}
// From the bundle: the newest patch note's timestamp (ms) and each section's hrid list. A part it cannot read is null, and named in `unread`.
export function readBundle(text) {
    const out = { patchNote: null, sets: {}, unread: [] };
    const pm = /patchNotes:\[\{timestamp:([0-9.e+]+)/.exec(text);
    if (pm && Number.isFinite(Number(pm[1]))) out.patchNote = Number(pm[1]); else out.unread.push('patch notes');
    for (const { section, prefix } of SECTIONS) {
        const lit = objectAfter(text, section);
        let keys = null;
        if (lit) {
            try { keys = Object.keys(JSON.parse(lit)); } catch { keys = [...lit.matchAll(/"(\/[a-z_]+\/[^"]+)":/g)].map((m) => m[1]); }
        }
        if (!keys || !keys.length) { out.sets[section] = null; out.unread.push(section); continue; }
        out.sets[section] = keys.filter((k) => k.startsWith(prefix)).sort();
    }
    return out;
}
export const minus = (a, b) => { const s = new Set(b); return a.filter((x) => !s.has(x)); };

// ---- git ----
export function makeGit(repo) {
    return (args) => {
        const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 256 << 20 });
        if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr || r.error?.message || '').trim()}`);
        return r.stdout;
    };
}
// Every upstream branch (not the HEAD alias) -> its commits not in origin/main: [{ sha, date, subject, files }].
export function upstreamPending(git) {
    const out = {};
    for (const line of git(['for-each-ref', '--format=%(refname:short)%09%(symref)', 'refs/remotes/upstream']).split('\n')) {
        const [ref, sym] = line.split('\t');
        if (!ref || sym) continue;
        const log = git(['log', '--cherry-pick', '--right-only', '--no-merges', '--format=%H%x09%cs%x09%s', `origin/main...${ref}`]);
        out[ref] = log.split('\n').filter(Boolean).map((l) => { const [sha, date, ...s] = l.split('\t'); return { sha, date, subject: s.join('\t') }; });
    }
    return out;
}
// The folder a server's map is in on origin/main: data/live/ for live when the map has a live copy (only a test patch gives it one), else data/.
const forkDir = (git, server, map) => (server === 'live' && git(['ls-tree', '--name-only', 'origin/main', `${DATA}live/${map}.json`]).trim() ? DATA + 'live/' : DATA);
const forkKeys = (git, dir, map) => Object.keys(JSON.parse(git(['show', `origin/main:${dir}${map}.json`]))).sort();

// ---- The run ----
// deps: { git(args) -> stdout, fetchText(url) -> Promise<string>, now() -> ms }. state: the last run's (or {}). Returns { next, fire, held, body, log }.
export async function check(state, deps) {
    const now = deps.now();
    const next = { upstreamSeen: [...(state.upstreamSeen ?? [])], servers: { ...(state.servers ?? {}) }, failing: { ...(state.failing ?? {}) }, lastRun: now };
    const parts = [], log = [];
    let liveChanged = false;
    const failed = (key, err) => {
        log.push(`${key}: ${err.message ?? err}`);
        if (!(key in next.failing)) { next.failing[key] = now; parts.push(`## Could not read: ${key}\n\n${err.message ?? err}\n\nNamed once; the watch says nothing more about it until it reads it again.`); }
    };
    const recovered = (key) => { delete next.failing[key]; };

    // (1) upstream
    try {
        deps.git(['fetch', '--quiet', 'upstream']);
        deps.git(['fetch', '--quiet', 'origin']);
        recovered('git fetch');
        const pending = upstreamPending(deps.git);
        const seen = new Set(next.upstreamSeen);
        const lines = [];
        for (const [ref, commits] of Object.entries(pending)) {
            const fresh = commits.filter((c) => !seen.has(c.sha));
            if (!fresh.length) continue;
            const files = new Set();
            for (const c of fresh) for (const f of deps.git(['show', '--name-only', '--format=', c.sha]).split('\n')) if (f) files.add(f);
            const src = [...files].filter((f) => f.startsWith('src/')).sort();
            const data = src.filter((f) => f.startsWith('src/combatsimulator/data/')), code = src.filter((f) => !f.startsWith('src/combatsimulator/data/'));
            const rest = [...files].filter((f) => !f.startsWith('src/')), tops = [...new Set(rest.map((f) => f.includes('/') ? f.slice(0, f.indexOf('/') + 1) : f))].sort();
            lines.push(`### \`${ref}\`: ${fresh.length} new, ${commits.length} not in the fork's main in all`, '');
            for (const c of fresh.slice(0, MAX_LINES)) lines.push(`- \`${c.sha.slice(0, 7)}\` ${c.date} ${c.subject}`);
            if (fresh.length > MAX_LINES) lines.push(`- and ${fresh.length - MAX_LINES} more`);
            lines.push('', `- Data files touched: ${data.length ? data.map((f) => '`' + f + '`').join(', ') : 'none'}`, `- Other files under \`src/\`: ${code.length ? code.map((f) => '`' + f + '`').join(', ') : 'none'}`, `- Files outside \`src/\`: ${rest.length ? `${rest.length}, in ${tops.slice(0, MAX_LINES).map((t) => '`' + t + '`').join(', ')}` : 'none'}`, '');
            for (const c of fresh) seen.add(c.sha);
        }
        // Keep only what is still pending, so a branch merged into main and pushed again later is told again.
        const pendingShas = new Set(Object.values(pending).flat().map((c) => c.sha));
        next.upstreamSeen = [...seen].filter((s) => pendingShas.has(s)).sort();
        if (lines.length) parts.push(`## Upstream: new commits\n\n${lines.join('\n').trimEnd()}`);
        else log.push('upstream: nothing new');
    } catch (e) { failed('git fetch', e); }

    // (2) the game
    for (const sv of SERVERS) {
        const key = `${sv.name} server`;
        try {
            const bundle = bundleName(await deps.fetchText(sv.url));
            if (!bundle) throw new Error(`${sv.url} names no static/js/main.<hash>.chunk.js`);
            const was = next.servers[sv.name];
            if (was && was.bundle === bundle) { recovered(key); log.push(`${sv.name}: bundle ${bundle} unchanged`); continue; }
            const read = readBundle(await deps.fetchText(new URL(`static/js/${bundle}`, sv.url).href));
            recovered(key);
            const lines = [`- Client bundle: ${was ? `\`${was.bundle}\` -> ` : ''}\`${bundle}\``];
            if (read.patchNote == null) lines.push('- Patch notes: not found in the bundle');
            else if (!was || was.patchNote !== read.patchNote) lines.push(`- Newest patch note: ${brt(read.patchNote)}${was?.patchNote ? ` (was ${brt(was.patchNote)})` : ''}`);
            else lines.push(`- Newest patch note unchanged (${brt(read.patchNote)})`);
            const gaps = [], dirs = new Set();
            for (const sc of SECTIONS) {
                const cur = read.sets[sc.section];
                if (!cur) { lines.push(`- ${sc.label}: the name bundle's \`${sc.section}\` could not be read`); continue; }
                const old = was?.sets?.[sc.section];
                if (old) {
                    const add = minus(cur, old), rem = minus(old, cur);
                    if (add.length || rem.length) lines.push(`- ${sc.label} since last run: ${listOf('added', add)}${add.length && rem.length ? '; ' : ''}${listOf('removed', rem)}`);
                }
                let fork;
                try { const dir = forkDir(deps.git, sv.name, sc.map); fork = forkKeys(deps.git, dir, sc.map); dirs.add(dir); } catch (e) { gaps.push(`- ${sc.label}: the fork's \`${sc.map}.json\` could not be read (${e.message})`); continue; }
                fork = fork.filter((k) => k.startsWith(sc.prefix));
                const g = minus(cur, fork), f = minus(fork, cur);
                if (g.length) gaps.push(`- ${sc.label} in the game, not in the fork: ${g.length}: ${cap(g)}`);
                if (f.length) gaps.push(`- ${sc.label} in the fork, not in the game: ${f.length}: ${cap(f)}`);
            }
            lines.push('', `Against the fork's ${[...dirs].map((d) => `\`${d}\``).join(' and ') || 'maps'} on origin/main:`, '', ...(gaps.length ? gaps : ['- the same items, monsters, abilities and combat zones']));
            parts.push(`## ${sv.name === 'live' ? 'Live' : 'Test'} server: new client build\n\n${lines.join('\n')}`);
            if (sv.name === 'live') liveChanged = true;
            next.servers[sv.name] = { bundle, patchNote: read.patchNote, sets: read.sets, seenAt: now };
        } catch (e) { failed(key, e); }
    }

    if (!parts.length) return { next, fire: false, held: true, body: null, log };
    const body = [
        `Change watch, {now}: something moved since the last run (${state.lastRun ? brt(state.lastRun) : 'first run'}).`, '',
        parts.join('\n\n'),
        ...(parts.some((p) => p.includes('server: new client build')) ? ['', 'A client build with no hrid change can still change stats of existing entries: the game sends its data maps only after a login, so this watch cannot see them.'] : []),
    ].join('\n');
    return { next, fire: true, held: !liveChanged, body, log };
}
const cap = (a) => a.slice(0, MAX_LINES).map((x) => '`' + x + '`').join(', ') + (a.length > MAX_LINES ? `, and ${a.length - MAX_LINES} more` : '');
const listOf = (what, a) => a.length ? `${a.length} ${what} (${cap(a)})` : '';

// The relay's send: true when it printed INBOX OK.
export function sendWithRelay(settings, bodyFile, held) {
    const args = ['--send-message', settings.recipient, '--body-file', bodyFile, '--from', settings.from];
    // Every time in the body is a dated past event (a patch note, the last run), but the relay refuses a clock time later than now unless told:
    // "2026-09-27 22:00 BRT" sent at 00:19 would read as later today.
    args.push('--future-time');
    if (held) args.push('--with-next-turn');
    if (settings.task) args.push('--task', settings.task);
    const r = spawnSync(settings.relay, args, { encoding: 'utf8' });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`.trim();
    return { ok: r.status === 0 && /^INBOX OK/m.test(out), out };
}

async function fetchText(url) {
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60e3) });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.text();
}

async function main(argv) {
    const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
    const configPath = arg('--config'), reportFile = arg('--report-file');
    if (!configPath) { console.error('Usage: node tools/watch/change-watch.mjs --config <settings.json> [--report-file <path>]'); return 2; }
    const dir = path.dirname(path.resolve(configPath));
    const settings = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const stateFile = path.join(dir, 'state.json'), logFile = path.join(dir, 'watch.log');
    const write = (line) => { const l = `${stamp(Date.now())} ${line}`; fs.appendFileSync(logFile, l + '\n'); console.log(l); };
    const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
    const r = await check(state, { git: makeGit(root), fetchText, now: Date.now });
    for (const l of r.log) write(l);
    const save = () => fs.writeFileSync(stateFile, JSON.stringify(r.next, null, 1));
    if (!r.fire) { save(); write('quiet: nothing moved'); return 0; }
    if (reportFile) { fs.writeFileSync(reportFile, r.body); save(); write(`fired: report written to ${reportFile}, not sent`); return 0; }
    for (const k of ['relay', 'recipient', 'from']) if (!settings[k]) { write(`fired, not sent: the settings have no "${k}"`); return 1; }
    fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
    const bodyFile = path.join(dir, 'outbox', `${new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '')}.md`);
    fs.writeFileSync(bodyFile, r.body);
    const sent = sendWithRelay(settings, bodyFile, r.held);
    if (!sent.ok) { write(`fired, send failed (state kept, retried next run): ${sent.out.replace(/\s+/g, ' ')}`); return 1; }
    save();
    write(`fired: sent ${r.held ? 'held' : 'normal'} to ${settings.recipient} (${bodyFile}): ${/^INBOX OK.*$/m.exec(sent.out)[0]}`);
    return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
