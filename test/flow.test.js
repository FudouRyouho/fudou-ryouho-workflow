import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const origin = 'lab@hub:projects/study/study.git';

// A PC checkout, its hub bare repository and a bare "GitHub", all on disk.
// Git and the hub script really run; only the SSH transport is replaced.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-flow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pc = path.join(root, 'pc');
  const hub = path.join(root, 'projects/study/study.git');
  const github = path.join(root, 'github.git');
  const env = { ...process.env, HOME: root, USERPROFILE: root, FUDOU_RYOUHO_WORKFLOW_HOME: root,
    GIT_CONFIG_GLOBAL: path.join(root, 'empty'), GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' };
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const local = (...args) => git(pc, ...args);
  const commit = label => local('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit', '-qm', label, '--allow-empty');
  git(root, 'init', '-q', '-b', 'master', pc);
  commit('base');
  git(root, 'clone', '-q', '--bare', '--no-local', pc, hub);
  git(root, 'clone', '-q', '--bare', '--no-local', pc, github);
  git(hub, 'remote', 'add', 'github', github);
  local('remote', 'add', 'origin', origin);
  local('switch', '-qc', 'feat/x');
  commit('work');
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ values: { host: 'lab@hub' }, targets: [] }));

  const sh = process.platform === 'win32'
    ? path.resolve(local('--exec-path'), '../../../bin/sh.exe') : 'sh';
  const calls = [];
  const io = {
    env, cwd: pc,
    flowPush(args, options) {
      calls.push('push');
      assert.match(options.env.GIT_SSH_COMMAND, /IdentityAgent=none/);
      const replaced = args.map(a => a === 'origin' ? hub : a);
      return execFileSync('git', replaced, { cwd: options.cwd, env, encoding: 'utf8', stdio: 'pipe' });
    },
    flowSSH(host, script) {
      calls.push('ssh');
      assert.equal(host, 'lab@hub');
      return execFileSync(sh, ['-s'], { cwd: root, input: script, env, encoding: 'utf8', stdio: 'pipe' });
    },
  };
  async function run(...args) {
    const lines = [];
    const code = await main(['flow', ...args], { ...io, log: line => lines.push(line) });
    return { code, output: lines.join('\n') };
  }
  const tip = (repo, ref = 'refs/heads/feat/x') => {
    try { return git(repo, 'rev-parse', '--verify', '--quiet', ref); } catch { return null; }
  };
  // A commit made on one side only, as a merged pull request leaves it on GitHub.
  // The label keeps two one-sided commits from getting the same hash.
  const advance = (repo, branch = 'master') => {
    const next = git(repo, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
      'commit-tree', '-p', branch, '-m', 'ahead in ' + path.basename(repo), branch + '^{tree}');
    git(repo, 'update-ref', 'refs/heads/' + branch, next);
    return next;
  };
  const current = () => local('symbolic-ref', '--short', 'HEAD');
  return { root, pc, hub, github, local, commit, calls, io, run, tip, advance, current, git };
}

test('push sends the current branch to the hub only', async t => {
  const { pc, hub, github, run, tip } = fixture(t);
  const result = await run('push');
  assert.equal(result.code, 0, result.output);
  assert.equal(tip(hub), tip(pc));
  assert.equal(tip(github), null);
  assert.match(result.output, /feat\/x/);
  assert.match(result.output, /Hub: pushed/);
});

test('publish sends the branch to the hub and then to GitHub', async t => {
  const { pc, hub, github, calls, run, tip } = fixture(t);
  const result = await run('publish');
  assert.equal(result.code, 0, result.output);
  assert.equal(tip(hub), tip(pc));
  assert.equal(tip(github), tip(pc));
  assert.deepEqual(calls, ['push', 'ssh']);
  assert.match(result.output, /GitHub: published/);
});

test('uncommitted changes are listed and do not block', async t => {
  const { pc, hub, run, tip } = fixture(t);
  fs.writeFileSync(path.join(pc, 'draft.txt'), 'x');
  const result = await run('push');
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /not committed.*draft\.txt/s);
  assert.equal(tip(hub), tip(pc));
});

test('a rejected hub push stops publish before GitHub and forces nothing', async t => {
  const { pc, hub, github, local, commit, calls, run, tip } = fixture(t);
  assert.equal((await run('push')).code, 0);
  const onHub = tip(hub);
  local('reset', '-q', '--hard', 'HEAD~1');
  commit('rewritten');
  calls.length = 0;
  const result = await run('publish');
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /Hub push failed/);
  assert.deepEqual(calls, ['push']);
  assert.equal(tip(hub), onHub);
  assert.notEqual(tip(hub), tip(pc));
  assert.equal(tip(github), null);
});

test('a GitHub failure is a partial result that keeps the hub push', async t => {
  const { pc, hub, github, run, tip } = fixture(t);
  fs.rmSync(github, { recursive: true, force: true });
  const result = await run('publish', '--json');
  assert.equal(result.code, 2, result.output);
  const answer = JSON.parse(result.output);
  assert.equal(answer.ok, false);
  assert.equal(answer.data.hub, 'pushed');
  assert.equal(answer.data.github, 'failed');
  assert.equal(answer.data.commit, tip(pc));
  assert.ok(answer.data.error);
  assert.equal(tip(hub), tip(pc));
});

test('dry run prints the exact commands and runs none', async t => {
  const f = fixture(t);
  // A branch name that a shell would expand if it were printed unquoted.
  f.local('switch', '-qc', 'feat/$x;y');
  const result = await f.run('publish', '--dry-run', '--json');
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(f.calls, []);
  assert.equal(f.tip(f.hub, 'refs/heads/feat/$x;y'), null);
  const [push, publish] = JSON.parse(result.output).data.commands;
  assert.match(push, /^GIT_SSH_COMMAND='ssh .*IdentityAgent=none' git push origin '[0-9a-f]{40}:refs\/heads\/feat\/\$x;y'$/);

  // What was previewed is, byte for byte, what a real run sends to the hub.
  let sent;
  const transport = f.io.flowSSH;
  f.io.flowSSH = (host, script) => { sent = script; return transport(host, script); };
  assert.equal(await main(['flow', 'publish'], { ...f.io, log() {} }), 0);
  assert.match(publish, /^ssh .*IdentityAgent=none -- lab@hub 'sh -s' <<'EOF'\n/);
  assert.equal(publish.slice(publish.indexOf('\n') + 1), sent + 'EOF');
});

test('a commit made while the push runs is not sent', async t => {
  const f = fixture(t);
  const previewed = f.tip(f.pc);
  const send = f.io.flowPush;
  f.io.flowPush = (args, options) => { f.commit('late'); return send(args, options); };
  assert.equal(await main(['flow', 'publish'], { ...f.io, log() {} }), 0);
  assert.notEqual(f.tip(f.pc), previewed);
  assert.equal(f.tip(f.hub), previewed);
  assert.equal(f.tip(f.github), previewed);
});

test('--expect refuses a destination, branch or commit other than the previewed one', async t => {
  const f = fixture(t);
  const preview = JSON.parse((await f.run('push', '--dry-run', '--json')).output).data;
  assert.equal(preview.destination, 'lab@hub:projects/study/study.git');
  const expected = [preview.destination, preview.branch, preview.commit];
  for (const index of [0, 1, 2]) {
    const wrong = expected.map((part, i) => i === index ? part + '0' : part).join(' ');
    const result = await f.run('push', '--expect', wrong);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /changed since the preview/);
  }
  assert.deepEqual(f.calls, []);
  const result = await f.run('push', '--expect', expected.join(' '));
  assert.equal(result.code, 0, result.output);
});

test('--path selects another checkout', async t => {
  const { root, pc, hub, io, tip } = fixture(t);
  const code = await main(['flow', 'push', '--path', pc], { ...io, cwd: root, log() {} });
  assert.equal(code, 0);
  assert.equal(tip(hub), tip(pc));
});

test('nothing is sent from a foreign origin, a redirected push URL or a detached HEAD', async t => {
  const cases = [
    [f => f.local('remote', 'set-url', 'origin', 'evil:projects/study/study.git'), /configured hub/],
    [f => f.local('remote', 'set-url', '--push', 'origin', 'evil:projects/study/study.git'), /push URL/],
    [f => f.local('switch', '-q', '--detach'), /flow push.*named branch/],
  ];
  for (const [arrange, message] of cases) {
    const f = fixture(t);
    arrange(f);
    const result = await f.run('push');
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, message);
    assert.deepEqual(f.calls, []);
  }
});

test('unknown subcommands and options are refused', async t => {
  const { run, calls } = fixture(t);
  for (const args of [[], ['merge'], ['push', '--force'], ['push', '--path']]) {
    const result = await run(...args);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /Usage: .*flow push\|publish/);
  }
  assert.deepEqual(calls, []);
});

test('project flow selects a registered checkout or a path from any directory', async t => {
  const { root, pc, hub, io, calls, tip } = fixture(t);
  const call = async (...args) => {
    const lines = [];
    const code = await main(['project', ...args], { ...io, cwd: root, log: line => lines.push(line) });
    return { code, output: lines.join('\n') };
  };
  assert.equal((await call('add', pc, '--name', 'study')).code, 0);

  let result = await call('flow', 'push', 'study', '--dry-run', '--json');
  assert.equal(result.code, 0, result.output);
  assert.equal(JSON.parse(result.output).data.commands.length, 1);
  assert.deepEqual(calls, []);

  result = await call('flow', 'push', 'study');
  assert.equal(result.code, 0, result.output);
  assert.equal(tip(hub), tip(pc));

  result = await call('flow', 'publish', pc);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /GitHub: published/);

  calls.length = 0;
  assert.equal((await call('disable', 'study')).code, 0);
  for (const [args, message] of [
    [['flow', 'push', 'study'], /disabled.*before publishing/i],
    [['flow', 'push', 'unknown'], /not registered/],
    [['flow', 'push', 'study', 'extra'], /Usage: project flow/],
    [['flow', 'push', '--path', pc], /Usage: project flow/],
    [['flow', 'merge', 'study'], /Usage: /],
  ]) {
    result = await call(...args);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, message);
  }
  assert.deepEqual(calls, []);
});

test('pull brings the default branch and tags from GitHub and switches to it', async t => {
  const f = fixture(t);
  const next = f.advance(f.github);
  f.git(f.github, 'tag', 'v1', next);
  fs.writeFileSync(path.join(f.pc, 'notes.md'), 'x');
  const result = await f.run('pull');
  assert.equal(result.code, 0, result.output);
  assert.equal(f.tip(f.hub, 'refs/heads/master'), next);
  assert.equal(f.tip(f.hub, 'refs/tags/v1'), next);
  assert.equal(f.tip(f.pc, 'refs/heads/master'), next);
  assert.equal(f.current(), 'master');
  assert.match(result.output, /Branch: master @ /);
  assert.match(result.output, /was on feat\/x/i);
});

test('pull keeps a hub default branch that is ahead of GitHub', async t => {
  const f = fixture(t);
  const next = f.advance(f.hub);
  const result = await f.run('pull');
  assert.equal(result.code, 0, result.output);
  assert.equal(f.tip(f.pc, 'refs/heads/master'), next);
  assert.notEqual(f.tip(f.github, 'refs/heads/master'), next);
});

test('pull creates the default branch when the checkout does not have it', async t => {
  const f = fixture(t);
  f.local('branch', '-qD', 'master');
  const result = await f.run('pull');
  assert.equal(result.code, 0, result.output);
  assert.equal(f.current(), 'master');
});

test('pull stops on a hub or PC divergence and leaves the checkout where it was', async t => {
  const hubSide = fixture(t);
  const hubTip = hubSide.advance(hubSide.hub);
  hubSide.advance(hubSide.github);
  let result = await hubSide.run('pull');
  assert.equal(result.code, 1, result.output);
  assert.equal(hubSide.tip(hubSide.hub, 'refs/heads/master'), hubTip);
  assert.equal(hubSide.current(), 'feat/x');

  const pcSide = fixture(t);
  const pcTip = pcSide.advance(pcSide.pc);
  pcSide.advance(pcSide.github);
  result = await pcSide.run('pull');
  assert.equal(result.code, 2, result.output);
  assert.match(result.output, /diverged/i);
  assert.equal(pcSide.tip(pcSide.pc, 'refs/heads/master'), pcTip);
  assert.equal(pcSide.current(), 'feat/x');
});

test('pull refuses uncommitted tracked changes before touching the hub, and dry-run runs nothing', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.pc, 'tracked.txt'), 'a');
  f.local('add', 'tracked.txt');
  let result = await f.run('pull');
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /commit or stash.*tracked\.txt/i);
  f.local('reset', '-q');
  result = await f.run('pull', '--dry-run');
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /git fetch github --tags/);
  assert.match(result.output, /git merge --ff-only/);
  assert.deepEqual(f.calls, []);
  assert.equal(f.current(), 'feat/x');
});

test('pull says so when there is nothing to bring', async t => {
  const f = fixture(t);
  let result = await f.run('pull');
  assert.match(result.output, /PC: already up to date/);
  f.local('switch', '-q', 'feat/x');
  const ahead = f.advance(f.pc);
  result = await f.run('pull');
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /PC: ahead of the hub/);
  assert.equal(f.tip(f.pc, 'refs/heads/master'), ahead);
});

const head = 'a'.repeat(40);
const ready = { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', headRefOid: head, headRefName: 'feat/x',
  baseRefName: 'main', statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] };

// GitHub is a stub: the pull request it shows, the ones stacked on it, and the merge.
function merging(t, pr = {}, options = {}) {
  const f = fixture(t);
  const gh = [];
  let merged = false;
  f.io.flowSSH = (host, script) => {
    f.calls.push('ssh');
    assert.match(script, /git remote get-url github/);
    return (options.url ?? 'https://github.com/owner/study.git') + '\n';
  };
  f.io.flowGh = args => {
    gh.push(args);
    if (args[1] === 'merge') {
      if (options.refuse) throw Object.assign(new Error('gh'), { stderr: 'Base branch was modified.' });
      merged = true;
      return '';
    }
    if (args[1] === 'list') return JSON.stringify(options.stacked ?? []);
    return JSON.stringify({ ...ready, ...pr, ...(merged ? { state: 'MERGED' } : {}) });
  };
  return { ...f, gh, merges: () => gh.filter(args => args[1] === 'merge') };
}

test('merge merges exactly the audited head and reports what is stacked on it', async t => {
  const f = merging(t, {}, { stacked: [{ number: 8 }] });
  const result = await f.run('merge', '7', '--head', head);
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(f.merges(), [['pr', 'merge', '7', '--repo', 'owner/study', '--merge', '--match-head-commit', head]]);
  assert.match(result.output, /Merged: #7 into main/);
  assert.match(result.output, /#8/);
  assert.match(result.output, /flow pull/);
});

test('merge refuses without touching the pull request', async t => {
  for (const [pr, args, message] of [
    [{}, ['7'], /--head/],
    [{}, ['7', '--head', 'abc123'], /full commit/],
    [{ headRefOid: 'b'.repeat(40) }, ['7', '--head', head], /head is bbbbbbb/],
    [{ state: 'CLOSED' }, ['7', '--head', head], /is closed/],
    [{ isDraft: true }, ['7', '--head', head], /draft/],
    [{ mergeable: 'CONFLICTING' }, ['7', '--head', head], /not mergeable/],
    [{ statusCheckRollup: [{ name: 'test', status: 'IN_PROGRESS', conclusion: '' }] }, ['7', '--head', head], /pending: test/],
    [{ statusCheckRollup: [{ context: 'ci', state: 'FAILURE' }] }, ['7', '--head', head], /failing: ci/],
    [{ statusCheckRollup: [] }, ['7', '--head', head], /no checks.*--no-checks/i],
  ]) {
    const f = merging(t, pr);
    const result = await f.run('merge', ...args);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, message);
    assert.deepEqual(f.merges(), []);
  }
});

test('merge accepts no checks only when told, and reports a refused or foreign target', async t => {
  let f = merging(t, { statusCheckRollup: [] });
  assert.equal((await f.run('merge', '7', '--head', head, '--no-checks')).code, 0);
  assert.equal(f.merges().length, 1);

  f = merging(t, {}, { refuse: true });
  let result = await f.run('merge', '7', '--head', head, '--json');
  assert.equal(result.code, 2, result.output);
  assert.equal(JSON.parse(result.output).data.merged, false);
  assert.match(result.output, /Base branch was modified/);

  f = merging(t, {}, { url: 'git@example.invalid:owner/study.git' });
  result = await f.run('merge', '7', '--head', head);
  assert.equal(result.code, 1, result.output);
  assert.deepEqual(f.gh, []);
});

test('merge dry-run runs nothing, and project flow merge selects a checkout', async t => {
  const f = merging(t);
  let result = await f.run('merge', '7', '--head', head, '--dry-run');
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, new RegExp('gh pr merge 7 --repo <owner/name> --merge --match-head-commit ' + head));
  assert.deepEqual([f.calls, f.gh], [[], []]);

  const call = async (...args) => {
    const lines = [];
    const code = await main(['project', ...args], { ...f.io, cwd: f.root, log: line => lines.push(line) });
    return { code, output: lines.join('\n') };
  };
  await call('add', f.pc, '--name', 'study');
  result = await call('flow', 'merge', '7', 'study', '--head', head);
  assert.equal(result.code, 0, result.output);
  assert.equal(f.merges().length, 1);
});

test('a merge that cannot be confirmed is not reported as failed, and only a github.com remote is used', async t => {
  let f = merging(t);
  const answer = f.io.flowGh;
  let views = 0;
  f.io.flowGh = args => {
    if (args[1] === 'view' && ++views > 1) throw new Error('timeout talking to api');
    return answer(args);
  };
  let result = await f.run('merge', '7', '--head', head, '--json');
  assert.equal(result.code, 2, result.output);
  assert.equal(JSON.parse(result.output).data.merged, null);
  assert.match(result.output, /gh accepted the merge, but it could not be confirmed/);
  assert.doesNotMatch(result.output, /Merge failed/);

  f = merging(t, {}, { url: 'https://example.com/github.com/evil/study' });
  result = await f.run('merge', '7', '--head', head);
  assert.equal(result.code, 1, result.output);
  assert.deepEqual(f.gh, []);

  for (const url of ['git@github.com:owner/study.git', 'ssh://git@github.com/owner/study']) {
    f = merging(t, {}, { url });
    assert.equal((await f.run('merge', '7', '--head', head)).code, 0);
    assert.equal(f.merges()[0][4], 'owner/study');
  }
});

test('pull refuses to overwrite a local ignored file that the update tracks', async t => {
  const f = fixture(t);
  // The hub default branch gains a tracked file that this checkout ignores.
  const work = path.join(f.root, 'work');
  f.git(f.root, 'clone', '-q', f.github, work);
  fs.writeFileSync(path.join(work, 'notes.txt'), 'from the remote\n');
  f.git(work, 'add', 'notes.txt');
  f.git(work, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid', 'commit', '-qm', 'track notes');
  f.git(work, 'push', '-q', 'origin', 'HEAD:master');
  fs.writeFileSync(path.join(f.pc, '.git', 'info', 'exclude'), 'notes.txt\n');
  fs.writeFileSync(path.join(f.pc, 'notes.txt'), 'my own notes\n');

  const result = await f.run('pull');

  assert.equal(result.code, 2);
  assert.match(result.output, /notes\.txt/);
  assert.equal(fs.readFileSync(path.join(f.pc, 'notes.txt'), 'utf8'), 'my own notes\n');
  assert.equal(f.current(), 'feat/x');
});

test('flow pull lists the files it removed from disk and how to recover them', async t => {
  const f = fixture(t);
  const as = ['-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid'];
  f.local('switch', '-q', 'master');
  fs.writeFileSync(path.join(f.pc, 'my note.md'), 'private\n');
  f.local('add', 'my note.md');
  f.local(...as, 'commit', '-qm', 'note');
  const had = f.local('rev-parse', 'master');
  f.local('push', '-q', f.hub, 'master');
  f.local('push', '-q', f.github, 'master');
  // Someone else stopped tracking the note; this PC is on the branch that still has it.
  const next = f.git(f.github, ...as, 'commit-tree', '-p', 'master', '-m', 'untrack', 'master~1^{tree}');
  f.git(f.github, 'update-ref', 'refs/heads/master', next);
  const { code, output } = await f.run('pull');
  assert.equal(code, 0, output);
  assert.equal(fs.existsSync(path.join(f.pc, 'my note.md')), false);
  assert.ok(output.includes('Removed from disk: my note.md'), output);
  assert.ok(output.includes(`git restore --source=${had.slice(0, 7)} --worktree -- "my note.md"`), output);
  const again = await f.run('pull');
  assert.ok(!again.output.includes('Removed from disk'), again.output);
});

test('flow pull lists renamed files and quotes names a shell would expand', async t => {
  const f = fixture(t);
  const as = ['-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid'];
  f.local('switch', '-q', 'master');
  fs.writeFileSync(path.join(f.pc, 'old name.md'), 'a note that keeps its content\n');
  fs.writeFileSync(path.join(f.pc, 'cost$HOME.md'), 'another one\n');
  f.local('add', 'old name.md', 'cost$HOME.md');
  f.local(...as, 'commit', '-qm', 'notes');
  const had = f.local('rev-parse', 'master');
  f.local('push', '-q', f.hub, 'master');
  f.local('mv', 'old name.md', 'new name.md');
  f.local('rm', '-q', 'cost$HOME.md');
  f.local(...as, 'commit', '-qm', 'rename and delete');
  f.local('push', '-q', f.github, 'master');
  f.local('reset', '-q', '--hard', had);
  const { code, output } = await f.run('pull');
  assert.equal(code, 0, output);
  assert.ok(output.includes('Removed from disk: old name.md'), output);
  assert.ok(output.includes(`--worktree -- 'cost$HOME.md'`), output);
});
