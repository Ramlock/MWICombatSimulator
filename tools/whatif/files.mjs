// How the What-if tools write and read their files (node-shell.mjs, look.mjs, runner/server.mjs, runner/chain-job.mjs): a process of theirs can be ended at any
// moment (closing the runner's window ends them all) and the power can go, and neither may leave a file that stops a search from going on.
//   writeWhole    a file that is replaced: the old or the new content, never a part
//   lineAppender  a file that grows by lines: a cut last line costs that line only
//   readJsonOr, readLines   the readers: a file or a line that is not whole reads as one that is not there (files cut before writeWhole was used, too)
// Code doc: docs/codebase/whatif-runner.md, "Files that are cut".
import { appendFileSync, closeSync, existsSync, fstatSync, fsyncSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Windows refuses to replace a file while another process has it open, even one of ours that only reads it (measured 2026-12-27), so a refused write is tried again.
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);

// Writes the text beside the file and puts it in the file's place in one step. Throws when the file stays held for about 5 s.
// `passing`: a file rewritten all the time that nothing depends on (progress.json): not forced to the disk, and a write that finds the file held is left out,
// the next one follows. Returns whether it was written.
export function writeWhole(file, text, { passing = false } = {}) {
    const tmp = file + '.tmp';
    for (let wait = 1, waited = 0; ; waited += wait, wait = Math.min(wait * 2, 50)) {
        try {
            const fd = openSync(tmp, 'w');
            try { writeFileSync(fd, text); if (!passing) fsyncSync(fd); } finally { closeSync(fd); } // on the disk before it takes the name: a power loss never leaves an empty file under it
            renameSync(tmp, file);
            return true;
        } catch (e) {
            if (!HELD.has(e.code) || (!passing && waited >= 5000)) throw e;
            if (passing && waited >= 30) return false;
        }
        pause(wait);
    }
}

// The file's JSON, or `none` when it is not there or not whole.
export function readJsonOr(file, none = null) {
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e instanceof SyntaxError || e.code === 'ENOENT' || e.code === 'ENOTDIR') return none; throw e; }
}

// The records of a file of JSON lines, in order; a line that does not parse is skipped.
export function readLines(file) {
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').flatMap((l) => { if (!l.trim()) return []; try { return [JSON.parse(l)]; } catch { return []; } });
}

const endsCut = (file) => {
    if (!existsSync(file)) return false;
    const fd = openSync(file, 'r');
    try { const { size } = fstatSync(fd), last = Buffer.alloc(1); return size > 0 && readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10; } finally { closeSync(fd); }
};

// Appends one record per call, each on its own line: the first call ends a last line that was cut before, so the new record is not lost with it.
export function lineAppender(file) {
    let first = true;
    return (record) => {
        const cut = first && endsCut(file);
        first = false;
        appendFileSync(file, (cut ? '\n' : '') + JSON.stringify(record) + '\n');
    };
}
