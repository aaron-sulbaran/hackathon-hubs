// The repo lock must work in a git worktree, where .git is a file, not a folder.
// Run: node --test tests/hub/worktree-lock-test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gitEnv = {
  GIT_AUTHOR_NAME: 'Hub Test',
  GIT_AUTHOR_EMAIL: 'hub-test@example.com',
  GIT_COMMITTER_NAME: 'Hub Test',
  GIT_COMMITTER_EMAIL: 'hub-test@example.com',
  GIT_TERMINAL_PROMPT: '0',
};

function sh(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...gitEnv } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

const BASE_TMP = process.env.HUB_TEST_TMP ?? tmpdir();
let worktree;
let lockPath;
let withRepoLock;
let root;

// The scratch hub goes when the suite ends, so a night of test runs does not fill the temp folder.
after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

before(async () => {
  mkdirSync(BASE_TMP, { recursive: true });
  root = mkdtempSync(join(BASE_TMP, 'hub-worktree-lock-'));
  const clone = join(root, 'clone');
  mkdirSync(clone);
  sh(['init', '-q', '-b', 'main'], clone);
  writeFileSync(join(clone, 'README.md'), 'seed\n');
  sh(['add', '-A'], clone);
  sh(['commit', '-q', '-m', 'seed'], clone);
  worktree = join(root, 'feature');
  sh(['worktree', 'add', '-q', '-b', 'feature', worktree], clone);
  // In a worktree .git is a file pointing at the shared git dir.
  assert.ok(statSync(join(worktree, '.git')).isFile());
  const commonDir = sh(['rev-parse', '--git-common-dir'], worktree);
  lockPath = join(commonDir, 'hub-cli.lock');
  process.env.HUB_DIR = worktree;
  ({ withRepoLock } = await import('../../scripts/hub.mjs'));
});

test('withRepoLock runs the work in a git worktree and cleans up', () => {
  assert.equal(withRepoLock(() => existsSync(lockPath)), true, 'the lock is held while the work runs');
  assert.equal(existsSync(lockPath), false);
});

test('a stale lock in the shared git dir does not block a worktree', () => {
  mkdirSync(lockPath);
  const old = new Date(Date.now() - 200000);
  utimesSync(lockPath, old, old);
  assert.equal(withRepoLock(() => 'ok'), 'ok');
  assert.equal(existsSync(lockPath), false);
});
