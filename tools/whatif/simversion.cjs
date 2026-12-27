// The version of the simulation's own code: a hash over every file of src/combatsimulator (its code and its game data). It changes when a file there
// changes and at nothing else, so a change of the page or of the search throws no stored run away. It stands in every run's key (runkey.mjs), in a search's id
// (runner/server.mjs) and beside its result (`simVersion`), so runs of two versions of the simulation are never averaged together.
// One function for both builds: the Node tools hash the files they run (a checkout, or the unpacked runner), webpack.config.js hashes them when the page is
// built and gives the page the same text as __SIM_VERSION__. Line ends are read as LF: a Windows checkout and the runner's zip hash alike.
// CommonJS, because webpack.config.js requires it. Code doc: docs/codebase/whatif-runner.md, "The simulation's version".
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

const SIM_DIR = path.join(__dirname, '..', '..', 'src', 'combatsimulator');

function simVersion(dir = SIM_DIR) {
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/')).sort();
    if (!files.length) throw new Error('no simulation files in ' + dir);
    const hash = createHash('sha256');
    for (const f of files) hash.update(f + '\0' + readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') + '\0');
    return hash.digest('hex').slice(0, 12);
}

module.exports = { simVersion };
