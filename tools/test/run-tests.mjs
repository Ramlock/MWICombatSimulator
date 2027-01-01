// The one tracked test loop: runs the named test files (names or paths, with or without extension), or all of them (tools/test/*.mjs and
// userscript/test/*), one after another, one log each under .test-logs/<stamp>/ (gitignored) with a timestamp on every line written, and prints
// one line per file: exit code, ok count, fail count, seconds. Exit code 0 when every file exits 0.
// When it is not already under HeavyRun (MWI_UNDER_HEAVYRUN unset) and D:\Apps\HeavyRun\HeavyRun.exe exists, it starts itself again through
// HeavyRun: one call when the files' minutes (LONG_MINUTES, else DEFAULT_MINUTES) fit HeavyRun's 60, else in parts of at most 60 (partsFor), one HeavyRun call each, one after another,
// with a total at the end. A run of every file leaves out whatif-runner-exe.mjs, and says why, when this commit has no built exe (exeArgs). Where
// HeavyRun does not exist it runs plainly. BROWSER is a no-op for every file; no core limit is ever passed. Every file it runs gets MWI_UNDER_HEAVYRUN=1,
// on both paths: the what-if files' guard (heavyrun-guard.mjs) ends any what-if file started without it. Arguments after -- go to every file it runs.
// Usage: node tools/test/run-tests.mjs [--strict] [file ...] [-- <file arguments>]        Docs: docs/codebase/test-loop.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LAUNCH_TIMEOUT_MS } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HEAVYRUN = 'D:\\Apps\\HeavyRun\\HeavyRun.exe';
export const DEFAULT_MINUTES = 1;
// Headroom for each HeavyRun call, once, not per file: the start of HeavyRun and node, and a short file on a loaded machine at low priority (whatif-margins.mjs, seconds alone, was killed at 1 min on 2026-12-11 while a sweep ran). Per file it would double a 40-file part past HeavyRun's 60.
export const START_MINUTES = 2;
// The long files (minutes each may take): about twice the time measured through this loop on 2026-11-15 (synthetic 409 s, presses 338 s,
// window 95 s, foods-drinks 65 s); whatif-runner-exe.mjs is not measured (needs a built exe). Every other file took under 40 s. On 2026-12-12, with the same-seed error (TODO row 169) and the cuts at t over df, synthetic took 1,734 s, presses 947 s, fallback 338 s, foods-drinks 312 s and window 207 s, on a loaded machine. whatif-runner.mjs took 527 s on 2026-12-20 on a loaded machine (98 s alone on 2026-12-21), so it is long now too. whatif-one-purchase.mjs (six searches) took 245 s on 2026-12-26 on a loaded machine.
export const LONG_MINUTES = { 'talisman-budget.mjs': 40, 'whatif-places-charge.mjs': 8, 'whatif-get-runner-page.mjs': 8, 'whatif-public-page.mjs': 14, 'whatif-runner.mjs': 18, 'whatif-runner-exe.mjs': 15, 'whatif-synthetic.mjs': 58, 'whatif-presses.mjs': 32, 'whatif-nonstop.mjs': 5, 'whatif-one-purchase.mjs': 8, 'whatif-window.mjs': 7, 'whatif-searched-page.mjs': 3, 'whatif-foods-drinks.mjs': 11, 'whatif-cut-redraw.mjs': 3, 'whatif-stage-counts.mjs': 8, 'whatif-stage-runs.mjs': 4, 'whatif-places.mjs': 10, 'whatif-gear.mjs': 10, 'whatif-cut-files.mjs': 5, 'whatif-runner-crash.mjs': 3, 'whatif-margins.mjs': 2, 'whatif-fallback.mjs': 12, 'whatif-books.mjs': 5, 'whatif-loadout-classes.mjs': 3, 'whatif-page-search.mjs': 10, 'whatif-page-window.mjs': 15, 'whatif-walk-page.mjs': 10, 'whatif-walk-earlier-page.mjs': 15, 'whatif-walk-runner-page.mjs': 30, 'whatif-reprice.mjs': 25, 'whatif-page-pool.mjs': 5, 'whatif-async-store.mjs': 3 };
// A file that starts Chrome (it names launchChrome) gets the launcher's whole wait on top of its own minutes, so a slow start on a full PC never runs it out of its time.
export const PAGE_MINUTES = LAUNCH_TIMEOUT_MS / 60000;
const pageTests = new Map();
export function isPageTest(file) {
    if (!pageTests.has(file)) {
        let text = '';
        try { text = fs.readFileSync(path.resolve(root, file), 'utf8'); } catch {}
        pageTests.set(file, /\blaunchChrome\b/.test(text));
    }
    return pageTests.get(file);
}
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

// The counts of a log's text: lines starting ok / PASS / pass / ✔, and FAIL / fail / not ok / ✖ (after the line's own timestamp, if any).
export function countLines(text) {
    let ok = 0, fail = 0, skipped = 0;
    for (const raw of String(text).split(/\r?\n/)) {
        const line = raw.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, '');
        if (/^(ok|PASS|pass|✔)\b/.test(line) || line.startsWith('✔')) ok++;
        else if (/^(FAIL|fail|not ok|NOT OK)\b/.test(line) || line.startsWith('✖')) fail++;
        else if (/^SKIPPED\b/.test(line)) skipped++;
    }
    return { ok, fail, skipped };
}
// Whether to start again through HeavyRun: not already under it, and it exists here.
// The HeavyRun memory floor: MEMORY_FLOOR_GB, or none when a what-if file is among the files (WHATIF_FLOOR_GB; null would mean unmeasured or 8 GB+: no floor).
export const MEMORY_FLOOR_GB = 3, WHATIF_FLOOR_GB = 6;   // what-if: the highest peak measured 2026-11-15 was +4.3 GB (whatif-presses.mjs), plus about 1 GB
export const memoryArgs = (files) => { const n = files.some((f) => path.basename(f).startsWith('whatif-')) ? WHATIF_FLOOR_GB : MEMORY_FLOOR_GB; return n ? ['--memory-gb', String(n)] : []; };
export const shouldRelaunch = (env, heavyRunExists) => !env.MWI_UNDER_HEAVYRUN && heavyRunExists;
// The minutes these files may take: the sum of each one's (a page test's with PAGE_MINUTES more) plus START_MINUTES once (never cut: over 60, the files run in parts).
export const minutesFor = (files) => START_MINUTES + files.reduce((s, f) => s + (LONG_MINUTES[path.basename(f)] ?? DEFAULT_MINUTES) + (isPageTest(f) ? PAGE_MINUTES : 0), 0);
// The files split into parts of at most MAX_MINUTES each (HeavyRun's limit), the what-if files apart from the rest (their memory floor is higher):
// the longest first, each into the first part with room. A single file over the limit makes a part of its own, which main() refuses.
export const MAX_MINUTES = 60;
export function partsFor(files) {
    const isWhatIf = (f) => path.basename(f).startsWith('whatif-');
    return [files.filter((f) => !isWhatIf(f)), files.filter(isWhatIf)].flatMap((group) => {
        const parts = [];
        for (const f of [...group].sort((a, b) => minutesFor([b]) - minutesFor([a]))) {
            const part = parts.find((p) => minutesFor([...p, f]) <= MAX_MINUTES);
            if (part) part.push(f); else parts.push([f]);
        }
        return parts;
    });
}
// The counts in a part's own last line ("N/M files passed skipped=K"), or null when it never got there (killed, or HeavyRun did not start it).
export function partTotal(text) {
    const m = [...String(text).matchAll(/ (\d+)\/(\d+) files passed skipped=(\d+)/g)].pop();
    return m ? { passed: Number(m[1]), files: Number(m[2]), skipped: Number(m[3]) } : null;
}
// The one-file runner's test needs a built WhatIfRunner.exe: its --exe and --commit, for the exe tools/release/release.ps1 built from this commit
// (<temp>/mwi-release-<short sha>/, whole once its .built mark stands), or null when there is none.
export const EXE_TEST = 'whatif-runner-exe.mjs';
export function exeArgs(shortSha, tmp = os.tmpdir()) {
    const dir = path.join(tmp, 'mwi-release-' + shortSha), exe = path.join(dir, 'WhatIfRunner.exe');
    return shortSha && fs.existsSync(exe) && fs.existsSync(path.join(dir, '.built')) ? ['--exe', exe, '--commit', shortSha] : null;
}
// The loop's exit code: 1 when a file failed, or under --strict when a file skipped anything.
export const exitCode = (results, strict) => results.some((r) => r.code !== 0 || (strict && r.skipped > 0)) ? 1 : 0;
// The modules in tools/test that are not test files: the loop itself and the what-if files' guard.
export const NOT_TESTS = ['run-tests.mjs', 'heavyrun-guard.mjs'];
// The loop's own arguments, and the files' (everything after the first --).
export const splitArgs = (argv) => {
    const i = argv.indexOf('--'), own = i < 0 ? argv : argv.slice(0, i);
    return { strict: own.includes('--strict'), names: own.filter((a) => a !== '--strict'), fileArgs: i < 0 ? [] : argv.slice(i + 1) };
};
// The environment of each file the loop runs: BROWSER a no-op, and the marker the what-if files' guard checks.
export const fileEnv = (env) => ({ ...env, BROWSER: 'true', MWI_UNDER_HEAVYRUN: '1' });
// The files to run: the named ones (resolved in tools/test then userscript/test), or all of them.
export function resolveFiles(names, dir = root) {
    const all = [...fs.readdirSync(path.join(dir, 'tools/test')).filter((f) => f.endsWith('.mjs') && !NOT_TESTS.includes(f)).map((f) => 'tools/test/' + f),
        ...fs.readdirSync(path.join(dir, 'userscript/test')).filter((f) => /\.(c|m)?js$/.test(f)).map((f) => 'userscript/test/' + f)];
    if (!names.length) return all;
    return names.map((n) => {
        const b = path.basename(n.replace(/\\/g, '/'));
        const hit = all.find((f) => path.basename(f) === b) ?? all.find((f) => path.basename(f).replace(/\.(test\.)?(c|m)?js$/, '') === b);
        if (!hit) throw new Error('no such test file: ' + n);
        return hit;
    });
}

async function runOne(file, logDir, fileArgs) {
    const log = fs.createWriteStream(path.join(logDir, path.basename(file) + '.log'));
    const t0 = Date.now(); let text = '', rest = '';
    const write = (chunk) => { rest += chunk; const lines = rest.split(/\r?\n/); rest = lines.pop(); for (const l of lines) { const s = `${stamp()} ${l}\n`; text += s; log.write(s); } };
    const code = await new Promise((resolve) => {
        const p = spawn(process.execPath, [file, ...fileArgs], { cwd: root, env: fileEnv(process.env), windowsHide: true });
        p.stdout.on('data', write); p.stderr.on('data', write);
        p.on('close', (c) => resolve(c ?? 1)); p.on('error', () => resolve(1));
    });
    if (rest) write('\n');
    log.end();
    const { ok, fail, skipped } = countLines(text);
    return { code, ok, fail, skipped, secs: Math.round((Date.now() - t0) / 1000) };
}

// Runs one part through HeavyRun, its output passed on as it comes. Returns its exit code and its counts (null when it did not finish).
async function runPart(files, strict, fileArgs) {
    let text = '';
    const p = spawn(HEAVYRUN, ['--label', `test loop, ${files.length} file(s), one node process at a time; headless Chrome for page tests`, '--minutes', String(minutesFor(files)), ...memoryArgs(files), '--wait', '--',
        process.execPath, fileURLToPath(import.meta.url), ...(strict ? ['--strict'] : []), ...files, ...(fileArgs.length ? ['--', ...fileArgs] : [])], { stdio: ['inherit', 'pipe', 'inherit'], env: fileEnv(process.env), windowsHide: true });
    p.stdout.on('data', (b) => { text += b; process.stdout.write(b); });
    const code = await new Promise((resolve) => { p.on('close', (c) => resolve(c ?? 1)); p.on('error', () => resolve(1)); });
    return { code, total: partTotal(text) };
}

async function main() {
    const { strict, names, fileArgs } = splitArgs(process.argv.slice(2));
    let files = resolveFiles(names);
    const shortSha = spawnSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).stdout?.trim();
    const builtExe = fileArgs.includes('--exe') ? [] : exeArgs(shortSha);
    let notRun = '';
    if (!names.length && !builtExe) {
        files = files.filter((f) => path.basename(f) !== EXE_TEST);
        notRun = `; not run: ${EXE_TEST} (no built WhatIfRunner.exe for commit ${shortSha}: tools/release/release.ps1 builds and tests it at a release)`;
        console.log(`${stamp()} ${notRun.slice(2)}`);
    }
    if (shouldRelaunch(process.env, fs.existsSync(HEAVYRUN))) {
        const parts = partsFor(files), over = parts.find((p) => minutesFor(p) > MAX_MINUTES);
        if (over) { console.log(`${stamp()} ${over[0]} may take ${minutesFor(over)} min, over HeavyRun's ${MAX_MINUTES}`); process.exit(2); }
        const done = [];
        for (const [i, part] of parts.entries()) {
            if (parts.length > 1) console.log(`${stamp()} part ${i + 1} of ${parts.length}: ${part.length} file(s), up to ${minutesFor(part)} min`);
            done.push(await runPart(part, strict, fileArgs));
        }
        if (parts.length === 1) process.exit(done[0].code);
        done.forEach((d, i) => console.log(`${stamp()} part ${i + 1}: ${d.total ? `${d.total.passed}/${d.total.files} files passed skipped=${d.total.skipped}` : `did not finish, ${parts[i].length} file(s)`} exit=${d.code}`));
        const sum = (k) => done.reduce((a, d) => a + (d.total?.[k] ?? 0), 0);
        console.log(`${stamp()} whole run: ${sum('passed')}/${files.length} files passed skipped=${sum('skipped')}${notRun}`);
        process.exit(done.some((d) => d.code !== 0) ? 1 : 0);
    }
    const logDir = path.join(root, '.test-logs', stamp().replace(/[: ]/g, '-'));
    fs.mkdirSync(logDir, { recursive: true });
    console.log(`${stamp()} logs: ${logDir}`);
    const results = [];
    for (const f of files) {
        const used0 = os.totalmem() - os.freemem(); let peak = 0;
        const timer = setInterval(() => { peak = Math.max(peak, os.totalmem() - os.freemem() - used0); }, 500);
        const r = await runOne(f, logDir, path.basename(f) === EXE_TEST && builtExe ? [...fileArgs, ...builtExe] : fileArgs);
        clearInterval(timer); results.push(r);
        console.log(`${stamp()} ${f} exit=${r.code} ok=${r.ok} fail=${r.fail} skipped=${r.skipped} ${r.secs}s peak=+${(peak / 2 ** 30).toFixed(1)}GB`);
    }
    const passed = results.filter((r) => r.code === 0).length, skipped = results.reduce((s, r) => s + r.skipped, 0);
    console.log(`${stamp()} ${passed}/${files.length} files passed skipped=${skipped}${strict ? ' (strict: a skip fails the loop)' : ''}`);
    process.exit(exitCode(results, strict));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
