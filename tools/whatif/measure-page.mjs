// Throughput of the page's own "Sim All Zones" (or "Sim All Solo"): headless Chrome on a page served from <dist>, the group export
// imported through the Group tab as a player would, every zone ticked, <hours> sim hours, Start, until the results table fills.
// Usage: node tools/whatif/measure-page.mjs <dist dir> <group-export.json> <hours> [--solo] [--port 8911]
// Prints wall seconds, places, sim hours, Chrome CPU seconds over the run (all its processes), cores busy, sim h per wall hour.
import { spawn, execSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [dist, file, hoursArg, ...rest] = process.argv.slice(2);
const hours = Number(hoursArg);
const solo = rest.includes('--solo');
const port = Number(rest[rest.indexOf('--port') + 1] || 8911) || 8911;
const dbg = port + 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '-d', dist], { stdio: 'ignore' });
const profile = mkdtempSync(path.join(os.tmpdir(), 'simspeed-chrome-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${dbg}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
const chromeCpu = () => Number(execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"Name='chrome.exe'\\" | Where-Object { $_.CommandLine -like '*${path.basename(profile)}*' } | ForEach-Object { $_.KernelModeTime + $_.UserModeTime } | Measure-Object -Sum).Sum"`).toString().trim() || 0) / 1e7;
try {
    let tabs;
    for (let i = 0; i < 50 && !tabs; i++) { await sleep(200); tabs = await fetch(`http://127.0.0.1:${dbg}/json`).then((r) => r.json()).catch(() => null); }
    const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const evalJs = async (expr) => { const m = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 500)); return m.result?.result?.value; };
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    for (let i = 0; i < 100; i++) { await sleep(300); if (await evalJs(`!!document.getElementById('buttonStartSimulation') && document.readyState === 'complete'`)) break; }
    await sleep(2000);
    const exp = readFileSync(file, 'utf8');
    const setup = await evalJs(`(async () => {
        document.getElementById('group-combat-tab').click();
        document.getElementById('inputSetGroupCombatAll').value = ${JSON.stringify(exp)};
        document.getElementById('buttonImportSet').click();
        await new Promise((r) => setTimeout(r, 1000));
        const t = document.getElementById(${JSON.stringify(solo ? 'simAllSoloToggle' : 'simAllZoneToggle')});
        t.checked = true; t.dispatchEvent(new Event('change'));
        document.querySelectorAll('#zoneCheckBox .zone-checkbox').forEach((c) => c.checked = true);
        const time = document.getElementById('inputSimulationTime'); time.value = ${hours}; time.dispatchEvent(new Event('change'));
        const players = [1,2,3,4,5].filter((i) => document.getElementById('player' + i)?.checked).length;
        return { players, ticked: document.querySelectorAll('#zoneCheckBox .zone-checkbox:checked').length, cores: navigator.hardwareConcurrency };
    })()`);
    const cpu0 = chromeCpu();
    const t0 = Date.now();
    await evalJs(`document.getElementById('buttonStartSimulation').click()`);
    let rows = 0;
    for (;;) {
        await sleep(500);
        // The Start button is never disabled (main.js leaves that line commented out); the results table fills only once every place is done.
        const s = await evalJs(`document.querySelectorAll('#allZonesData tbody tr').length`);
        if (s > 0) { rows = s; break; }
    }
    const wall = (Date.now() - t0) / 1000;
    const cpu = chromeCpu() - cpu0;
    // The places the page ran: zones ticked x their tiers, as main.js builds simHrids (one result row per place and player).
    const places = await evalJs(`(() => { let n = 0; document.querySelectorAll('#zoneCheckBox .zone-checkbox:checked').forEach(() => n++); return n; })()`);
    console.log(JSON.stringify({ solo, ...setup, zoneBoxesTicked: places, tableRows: rows, hours, wallSeconds: wall, chromeCpuSeconds: +cpu.toFixed(1), coresBusy: +(cpu / wall).toFixed(2) }, null, 1));
    ws.close();
} finally {
    chrome.kill(); server.kill();
}
