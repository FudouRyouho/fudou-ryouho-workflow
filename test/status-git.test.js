import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.js';

const bin = fileURLToPath(new URL('../bin/fudou-ryouho-workflow.js', import.meta.url));
const origin = 'lab@hub:projects/study/study.git';
const cache = 'refs/remotes/github/master';

function snapshot(root) {
  const hash = createHash('sha256');
  for (const name of fs.readdirSync(root, { recursive: true }).sort()) {
    const file = path.join(root, name);
    hash.update(name);
    if (fs.statSync(file).isFile()) hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-git-'));
  const previous = process.cwd();
  t.after(() => {
    process.chdir(previous);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const pc = path.join(root, 'renamed');
  const hub = path.join(root, 'projects/study/study.git');
  const env = { ...process.env, HOME: root, USERPROFILE: root, FUDOU_RYOUHO_WORKFLOW_HOME: root,
    GIT_CONFIG_GLOBAL: path.join(root, 'global.config'), GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' };
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n');
  const git = (cwd, ...args) => execFileSync('git', args, {
    cwd, env, encoding: 'utf8', input: '', stdio: 'pipe',
  }).trim();
  const local = (...args) => git(pc, ...args);
  const bare = (...args) => git(hub, ...args);
  git(root, 'init', '-q', '-b', 'master', pc);
  const commit = label => local('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit', '-qm', label, '--allow-empty');
  commit('base');
  git(root, 'clone', '-q', '--bare', '--no-local', pc, hub);
  bare('update-ref', cache, 'HEAD');
  local('remote', 'add', 'origin', origin);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ values: { host: 'lab@hub' }, targets: [] }));
  process.chdir(pc);

  // Run the actual remote command with Git for Windows' shell or POSIX sh, never SSH.
  const sh = process.platform === 'win32'
    ? path.resolve(local('--exec-path'), '../../../bin/sh.exe') : 'sh';
  const ssh = (host, script) => {
    assert.equal(host, 'lab@hub');
    return execFileSync(sh, ['-s'], { cwd: root, input: script, env, encoding: 'utf8', stdio: 'pipe' });
  };
  async function check(code, pcRow, hubRow, transport = ssh) {
    const before = snapshot(root);
    const lines = [];
    const result = await main(['status', 'git'], { env, statusSSH: transport, log: line => lines.push(line) });
    const output = lines.join('\n');
    assert.equal(result, code, output);
    assert.match(output, pcRow);
    assert.match(output, hubRow);
    assert.doesNotMatch(output, /[0-9a-f]{40}|refs\/|Unison|diff --git/);
    assert.equal(snapshot(root), before);
    return output;
  }
  return { root, pc, env, local, bare, commit, check };
}

test('study: active master, cached evidence and a local-only commit', async t => {
  const { commit, check } = fixture(t);
  const clean = /PC ↔ Hub +↑ 0 commits +↓ 0 commits/;
  const cached = /Hub ↔ GitHub +↑ 0 commits +↓ 0 commits.*last known/i;
  assert.match(await check(0, clean, cached), /Branch: master/);
  commit('local only');
  await check(0, /PC ↔ Hub +↑ 1 commit +↓ 0 commits/, cached);
});

test('missing branch, then behind and diverged; missing GitHub never hides PC counts', async t => {
  const { local, bare, commit, check } = fixture(t);
  const branch = "lab/study-'$HOME";
  local('switch', '-qc', branch);
  await check(2, /PC ↔ Hub +Missing hub branch/, /Hub ↔ GitHub +Missing hub branch/);
  const remote = bare('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'hub only');
  bare('update-ref', 'refs/heads/' + branch, remote);
  const missing = /Hub ↔ GitHub +Missing.*last known/i;
  await check(2, /PC ↔ Hub +↑ 0 commits +↓ 1 commit/, missing);
  commit('pc only');
  await check(2, /PC ↔ Hub +↑ 1 commit +↓ 1 commit.*diverged/i, missing);
  // Independent oracle, only after the observation.
  local('fetch', '-q', path.join(process.cwd(), '../projects/study/study.git'), 'refs/heads/' + branch);
  assert.equal(local('rev-list', '--left-right', '--count', 'HEAD...FETCH_HEAD'), '1\t1');
});

test('synthetic graph: 2/0 then 4/1, independent of the local tracking ref', async t => {
  const { local, bare, commit, check } = fixture(t);
  const other = bare('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'published');
  bare('update-ref', cache, other);
  for (let i = 0; i < 4; i++) commit('shared ' + i);
  bare('fetch', '-q', process.cwd(), 'master:master');
  commit('local one');
  commit('local two');
  await check(0, /PC ↔ Hub +↑ 2 commits +↓ 0 commits/, /Hub ↔ GitHub +↑ 4 commits +↓ 1 commit.*diverged/i);
  assert.equal(bare('rev-list', '--left-right', '--count', 'master...' + cache), '4\t1');
});

test('a shallow PC does not suppress an independent hub comparison; failed SSH is not zero', async t => {
  const { local, check } = fixture(t);
  fs.writeFileSync('.git/shallow', local('rev-parse', 'HEAD') + '\n');
  await check(2, /PC ↔ Hub +.*shallow/i, /Hub ↔ GitHub +↑ 0 commits +↓ 0 commits/);
  await check(2, /PC ↔ Hub +.*unavailable/i, /Hub ↔ GitHub +.*unavailable/i, () => { throw Error('offline'); });
});

test('executable rejects unrelated destinations and extra actions before attempting SSH', t => {
  const { local, env, root } = fixture(t);
  local('remote', 'set-url', 'origin', 'other@elsewhere:projects/study/study.git');
  const before = snapshot(root);
  for (const args of [['git'], ['git', 'sync'], ['git', '--diff']]) {
    const r = spawnSync(process.execPath, [bin, 'status', ...args], { env, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.equal(r.stderr, '');
    assert.match(r.stdout, args.length === 1 ? /origin.*configured hub/i : /Usage:.*status git/);
  }
  assert.equal(snapshot(root), before);
});
test('status git never contacts an unrelated host or a path outside the configured hub', async t => {
  const { local, env } = fixture(t);
  for (const url of [
    'evil:projects/study/study.git',
    'lab@hub:projects/../...git',
    'ssh://lab@hub/other/projects/study/study.git',
  ]) {
    local('remote', 'set-url', 'origin', url);
    let contacted = false;
    const code = await main(['status', 'git'], {
      env, log() {},
      statusSSH() { contacted = true; throw new Error('Unexpected transport'); },
    });
    assert.equal(code, 1);
    assert.equal(contacted, false);
  }
});

// `git commit` starts maintenance in the background, and its lock files come and go
// while snapshot() reads the folder.
test('the git of the fixture starts no background maintenance', (t) => {
  const { root, env, commit } = fixture(t);
  env.GIT_TRACE = path.join(root, 'trace.log');
  commit('traced');
  assert.doesNotMatch(fs.readFileSync(env.GIT_TRACE, 'utf8'), /maintenance run|gc --auto/);
});
