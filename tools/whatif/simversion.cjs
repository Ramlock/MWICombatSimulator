// The version of the simulation's own code: a hash over every file of ours that a run's figures come from: all of src/combatsimulator (its code and its game
// data) and RUN_FILES, the files outside it that a run process (batch.mjs --child) loads: the party's setup made into the simulation's units, a change applied
// to it, a run turned into money. It changes when one of these files changes and at nothing else, so a change of the page or of the search throws no stored run
// away. It stands in every run's key (runkey.mjs), in a search's id (runner/server.mjs) and beside its result (`simVersion`), so runs of two versions of the
// simulation are never averaged together. whatif-sim-version.mjs fails when a run process loads a file of ours that is not hashed.
// One function for both builds: the Node tools hash the files they run (a checkout, or the unpacked runner), webpack.config.js hashes them when the page is
// built and gives the page the same text as __SIM_VERSION__. Line ends are read as LF: a Windows checkout and the runner's zip hash alike.
// CommonJS, because webpack.config.js requires it. Code doc: docs/codebase/whatif-runner.md, "The simulation's version".
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SIM_DIR = 'src/combatsimulator';
const RUN_FILES = [
    'src/guildLevels.mjs', 'src/importGuildBuffs.js', 'src/simSetup.js', 'src/typedDropPrices.mjs', 'src/unitPrice.mjs', 'src/whatif/applyOps.mjs', 'src/whatif/dungeon.mjs', 'src/whatif/seals.mjs',
    'tools/calibration/default-player.mjs', 'tools/calibration/heap-shim.mjs', 'tools/calibration/hooks.mjs', 'tools/calibration/party.mjs', 'tools/calibration/setupDto.mjs', 'tools/calibration/setupDto-pure.mjs',
    'tools/whatif/batch.mjs', 'tools/whatif/engine.mjs', 'tools/whatif/engine-pure.mjs', 'tools/whatif/prices.mjs', 'tools/whatif/runTask.mjs', 'tools/whatif/variants.mjs',
];

// The hashed files, relative to `root`, with / between folders.
function simFiles(root = ROOT, runFiles = RUN_FILES) {
    const dir = path.join(root, SIM_DIR);
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => path.relative(root, path.join(f.parentPath, f.name)).split(path.sep).join('/'));
    if (!files.length) throw new Error('no simulation files in ' + dir);
    return [...files, ...runFiles].sort();
}

function simVersion(root = ROOT, runFiles = RUN_FILES) {
    const hash = createHash('sha256');
    for (const f of simFiles(root, runFiles)) hash.update(f + '\0' + readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n') + '\0');
    return hash.digest('hex').slice(0, 12);
}

module.exports = { simVersion, simFiles };
