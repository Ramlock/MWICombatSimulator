// Tests the pre-push guard (tools/release/pre-push) against a local bare repo, never GitHub: the bare repo sits at a temp path ending in
// github.com/Ramlock/MWICombatSimulator.git, so its URL matches the fork's the way the real one does, with no test switch in the hook.
// Run: node --test tools/release/pre-push.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const hook = join(dirname(fileURLToPath(import.meta.url)), 'pre-push');
let tmp, work, sha;
const git = (args, cwd = work) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
function push(ref, env = {}) {
    const e = { ...process.env, ...env };
    if (!('MWI_RELEASE_PUSH' in env)) delete e.MWI_RELEASE_PUSH;
    return spawnSync('git', ['push', 'origin', `${sha}:${ref}`], { cwd: work, encoding: 'utf8', env: e });
}

before(() => {
    tmp = mkdtempSync(join(tmpdir(), 'mwi-prepush-'));
    const bare = join(tmp, 'github.com', 'Ramlock', 'MWICombatSimulator.git');
    mkdirSync(bare, { recursive: true });
    git(['init', '-q', '--bare', bare], tmp);
    work = join(tmp, 'work');
    git(['init', '-q', work], tmp);
    git(['config', 'user.email', 'test@example.invalid']); git(['config', 'user.name', 'test']);
    git(['config', 'core.hooksPath', '.git/hooks']);   // the test repo's own hooks, whatever the machine's global setting
    git(['remote', 'add', 'origin', bare.replace(/\\/g, '/')]);
    writeFileSync(join(work, 'a.txt'), 'a\n'); git(['add', '.']); git(['commit', '-q', '-m', 'a']);
    sha = git(['rev-parse', 'HEAD']);
    mkdirSync(join(work, '.git', 'hooks'), { recursive: true });
    copyFileSync(hook, join(work, '.git', 'hooks', 'pre-push'));
});
after(() => rmSync(tmp, { recursive: true, force: true }));

test('a hand push to main is refused and names release.ps1', () => {
    const r = push('refs/heads/main');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /tools\/release\/release\.ps1/);
});
test('a push to main with a wrong sha in MWI_RELEASE_PUSH is refused', () => {
    const r = push('refs/heads/main', { MWI_RELEASE_PUSH: '0'.repeat(40) });
    assert.notEqual(r.status, 0);
});
test('a push to another branch passes', () => {
    const r = push('refs/heads/claude/some-branch');
    assert.equal(r.status, 0, r.stderr);
});
test('a push to main with the right sha in MWI_RELEASE_PUSH passes', () => {
    const r = push('refs/heads/main', { MWI_RELEASE_PUSH: sha });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(git(['ls-remote', 'origin', 'refs/heads/main']).split(/\s+/)[0], sha);
});
