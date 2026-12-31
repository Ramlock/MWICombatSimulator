// The code pages of docs/codebase/ name files and functions, not lines: each name they give must still exist in the code.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGES = ['README', 'build-and-entry', 'inputs', 'engine', 'buffs-and-modifiers', 'results-and-profit', 'game-data', 'observed-gaps', 'talismans'];
const read = (f) => readFileSync(ROOT + f, 'utf8');
const tracked = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
const code = tracked.filter((f) => /\.(m?js|cjs|json|html|ps1)$/.test(f) && !/^(dist|test[.]milkywayidle|docs|js)\//.test(f) && !f.endsWith('docs-names.mjs')).map(read).join('\n');
const words = new Set(code.match(/[A-Za-z_$][\w$]*/g));
// Named though no code has them: what nothing defines, the docs' own formula names, and names of the game's client.
const GONE = new Set(['mainWorkerOnMessage', 'customAlert', 'getProductCases', 'defMultiplier', 'labyrinthScale', 'playerN', 'shopItemDetailMap', 'talismansPanel', 'reducedThreat']);

const missing = [];
for (const page of PAGES) {
    for (const [, raw] of read(`docs/codebase/${page}.md`).matchAll(/`([^`\n]+)`/g)) {
        const span = raw.replace(/^[.][/]/, '').replace(/_i$/, '_'); // selectFood_i: one id per slot
        if (/^[\w./-]+\.(m?js|cjs|json|html|md|ps1)$/.test(span)) {
            if (!tracked.some((f) => f === span || f.endsWith('/' + span)) && !/^(dist|test[.]milkywayidle|[\d\w]+\.[0-9a-f]+)\b/.test(span)) missing.push(`${page}: ${span}`);
        } else if (/^[A-Za-z_]\w*(\.\w+)*(\(\))?$/.test(span)) {
            for (const name of span.replace('()', '').split('.')) if (/[a-z][A-Z]/.test(name) && !words.has(name) && !(name.endsWith("_") && code.includes(name)) && !GONE.has(name)) missing.push(`${page}: ${span}`);
        }
    }
}
if (missing.length) { console.error('Named in docs/codebase/ but not in the code:\n' + [...new Set(missing)].join('\n')); process.exit(1); }
console.log(`docs-names: every file and name of ${PAGES.length} pages exists`);
