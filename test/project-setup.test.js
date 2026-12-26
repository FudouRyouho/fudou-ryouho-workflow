import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const installed = spawnSync('unison', ['-version'], { encoding: 'utf8' }).stdout?.includes('2.54.0');
const real = { skip: installed ? false : 'Requires Unison 2.54.0' };
const github = 'https://github.com/someone/study.git';
const hubOrigin = 'lab@hub:projects/study/study.git';
const posix = p => p.replaceAll('\\', '/');

// A GitHub-cloned PC and a hub (bare repository plus sync folder), all on disk.
// Git, the probe script and Unison really run; only the SSH transport is replaced.
function fixture(t, { manifest = 'odd\nnotes.md\ngone\n' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-setup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pc = path.join(root, 'pc');
  const home = path.join(root, 'hub');
  const bare = path.join(home, 'projects/study/study.git');
  const sync = path.join(home, 'projects/study/sync');
  const state = path.join(root, 'state');
  const env = { ...process.env, HOME: root, USERPROFILE: root, UNISON: state,
    FUDOU_RYOUHO_WORKFLOW_HOME: root, GIT_CONFIG_GLOBAL: path.join(root, 'empty'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' };
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const commit = (cwd, label) => git(cwd, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit', '-qm', label, '--allow-empty');
  const write = (base, file, text) => {
    fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
    fs.writeFileSync(path.join(base, file), text);
  };
  git(root, 'init', '-q', '-b', 'master', pc);
  write(pc, '.gitignore', '.unison-paths\nodd/\n');
  git(pc, 'add', '.gitignore');
  commit(pc, 'base');
  git(root, 'clone', '-q', '--bare', '--no-local', pc, bare);
  git(pc, 'remote', 'add', 'origin', github);
  for (const dir of [sync, state]) fs.mkdirSync(dir, { recursive: true });
  write(sync, '.unison-paths', manifest);
  write(sync, 'odd/a.txt', 'alpha');
  write(sync, 'odd/deep/b c.txt', 'beta');
  write(sync, 'odd/.env', 'SECRET=1');
  write(sync, 'notes.md', 'notes');
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({
    values: { host: 'lab@hub', hubHome: '~', unisonRemote: '/usr/bin/unison' }, targets: [] }));

  const sh = process.platform === 'win32'
    ? path.resolve(git(pc, '--exec-path'), '../../../bin/sh.exe') : 'sh';
  const calls = [];
  let probeExtra = '';
  let answer = 'yes';
  const io = {
    env, cwd: pc, interactive: true,
    ask: async () => answer,
    setupSSH(host, script) {
      calls.push('ssh');
      assert.equal(host, 'lab@hub');
      return execFileSync(sh, ['-s'], { cwd: home, input: 'HOME=$PWD\n' + script, env,
        encoding: 'utf8', stdio: 'pipe' }) + probeExtra;
    },
    setupGit(args, options) {
      calls.push('git ' + args[0]);
      const replaced = args.map(a => a === 'origin' || a === hubOrigin ? bare : a);
      // A fetch from the bare path must still fill the origin refs.
      if (args[0] === 'fetch' && args[1] === 'origin') replaced.push('+refs/heads/*:refs/remotes/origin/*');
      return execFileSync('git', replaced, { cwd: options.cwd, env, encoding: 'utf8', stdio: 'pipe' });
    },
    setupUnison(args, options) {
      calls.push('unison');
      const local = args.map(a => a.startsWith('ssh://lab@hub/') ? posix(sync) : a);
      return spawnSync('unison', local, { ...options, env: { ...options.env, UNISON: state } });
    },
  };
  async function run(...args) {
    const lines = [];
    const code = await main(['project', 'setup', ...args], { ...io, log: line => lines.push(line) });
    return { code, output: lines.join('\n') };
  }
  const origin = () => git(pc, 'remote', 'get-url', 'origin');
  const snapshot = () => fs.readdirSync(sync, { recursive: true }).sort()
    .map(name => { const s = fs.statSync(path.join(sync, name)); return name + (s.isFile() ? ':' + fs.readFileSync(path.join(sync, name)) : ''); })
    .join('\n');
  return { root, pc, sync, bare, env, io, run, git, commit, write, origin, snapshot, calls,
    read: file => fs.readFileSync(path.join(pc, file), 'utf8'),
    has: file => fs.existsSync(path.join(pc, file)),
    say(value) { answer = value; },
    listing(extra) { probeExtra = extra; } };
}

const untouched = f => {
  assert.equal(f.origin(), github);
  assert.equal(f.has('.unison-paths'), false);
  assert.equal(f.has('.engram'), false);
  assert.equal(f.calls.includes('unison'), false);
};

test('without a hub for the name nothing is created', async t => {
  const f = fixture(t);
  fs.rmSync(f.sync, { recursive: true });
  const { code, output } = await f.run();
  assert.equal(code, 1);
  assert.match(output, /No hub for study.*\/skill-workflow/);
  assert.equal(fs.existsSync(f.sync), false);
  untouched(f);
});

test('dry run shows the plan and writes nothing', async t => {
  const f = fixture(t);
  const { code, output } = await f.run('--dry-run');
  assert.equal(code, 0, output);
  assert.match(output, /would point origin to lab@hub:projects\/study\/study\.git/);
  assert.match(output, /3 files/);
  assert.match(output, /Not on the hub: gone/);
  assert.match(output, /odd\/\.env/);
  assert.deepEqual(f.calls, ['ssh']);
  untouched(f);
});

test('without a terminal it refuses, and any answer but yes writes nothing', async t => {
  const f = fixture(t);
  f.io.interactive = false;
  let result = await f.run();
  assert.equal(result.code, 1);
  assert.match(result.output, /interactive terminal/);
  untouched(f);
  f.io.interactive = true;
  f.say('');
  result = await f.run();
  assert.equal(result.code, 1);
  untouched(f);
});

for (const [label, arrange, expected] of [
  ['the hub has no manifest', f => fs.rmSync(path.join(f.sync, '.unison-paths')), /no usable \.unison-paths/],
  ['the PC manifest differs', f => f.write(f.pc, '.unison-paths', 'other\n'), /differs from the hub/],
  ['an entry has files in Git', f => { f.write(f.pc, 'notes.md', 'x'); f.git(f.pc, 'add', 'notes.md'); }, /tracked by Git: notes\.md/],
  ['two names differ only in case', f => f.listing('f\t1\todd/A.txt\n'), /only in case: odd\/a\.txt, odd\/A\.txt/i],
]) {
  test('it stops before any write when ' + label, async t => {
    const f = fixture(t);
    arrange(f);
    const { code, output } = await f.run();
    assert.equal(code, 1);
    assert.match(output, expected);
    assert.equal(f.origin(), github);
    assert.equal(f.calls.includes('unison'), false);
  });
}

test('diverged branches keep origin as it was', async t => {
  const f = fixture(t);
  const other = path.join(f.root, 'other');
  f.git(f.root, 'clone', '-q', '--no-local', f.bare, other);
  f.commit(other, 'hub side');
  f.git(other, 'push', '-q', 'origin', 'master');
  f.commit(f.pc, 'pc side');
  const { code, output } = await f.run();
  assert.equal(code, 1);
  assert.match(output, /diverged/);
  assert.equal(f.origin(), github);
  assert.equal(f.has('odd'), false);
});

test('connects, pulls only by creating, and closes the setup', real, async t => {
  const f = fixture(t);
  const before = f.snapshot();
  const { code, output } = await f.run();
  assert.equal(code, 0, output);
  assert.equal(f.origin(), hubOrigin);
  assert.equal(f.git(f.pc, 'rev-parse', 'refs/remotes/origin/master'), f.git(f.bare, 'rev-parse', 'master'));
  assert.equal(f.read('odd/a.txt'), 'alpha');
  assert.equal(f.read('odd/deep/b c.txt'), 'beta');
  assert.equal(f.read('notes.md'), 'notes');
  assert.equal(f.has('odd/.env'), false);
  assert.equal(f.snapshot(), before);
  assert.deepEqual(JSON.parse(f.read('.engram/config.json')), { project_name: 'study' });
  assert.equal(f.git(f.pc, 'status', '--porcelain'), '');
  const registry = JSON.parse(fs.readFileSync(path.join(f.root, 'projects.json'), 'utf8'));
  assert.equal(registry.projects[0].name, 'study');
  assert.match(output, /Not on the hub: gone/);
  assert.match(output, /scp .*odd\/\.env/);
});

test('a rerun brings what is missing and never touches what differs', real, async t => {
  const f = fixture(t);
  assert.equal((await f.run()).code, 0);
  f.write(f.sync, 'odd/new.txt', 'new');
  let result = await f.run();
  assert.equal(result.code, 0, result.output);
  assert.equal(f.read('odd/new.txt'), 'new');

  f.write(f.sync, 'odd/a.txt', 'changed on the hub');
  result = await f.run();
  assert.equal(result.code, 1);
  assert.match(result.output, /odd\/a\.txt/);
  assert.equal(f.read('odd/a.txt'), 'alpha');
});

test('a deletion on the PC stops with a warning and leaves the hub alone', real, async t => {
  const f = fixture(t);
  assert.equal((await f.run()).code, 0);
  fs.rmSync(path.join(f.pc, 'odd/a.txt'));
  let before = f.snapshot();
  let result = await f.run();
  assert.equal(result.code, 1);
  assert.match(result.output, /odd\/a\.txt/);
  assert.match(result.output, /next normal sync deletes/);
  assert.equal(f.snapshot(), before);

  // A whole entry gone makes Unison abort.
  fs.rmSync(path.join(f.pc, 'notes.md'));
  result = await f.run();
  assert.equal(result.code, 1);
  assert.match(result.output, /notes\.md/);
  assert.match(result.output, /next normal sync deletes/);
  assert.equal(f.snapshot(), before);
});

test('a Unison that did not finish is a failure', async t => {
  const f = fixture(t);
  f.io.setupUnison = () => ({ status: 0, stdout: '', stderr: '' });
  const { code, output } = await f.run();
  assert.equal(code, 1);
  assert.match(output, /did not finish/);
  assert.equal(f.has('.engram'), false);
});

test('names with parentheses are reported whole, and a PC-only one is not a gap', real, async t => {
  const f = fixture(t);
  f.write(f.sync, 'odd/c (1).txt', 'hub');
  f.write(f.pc, 'odd/c (1).txt', 'pc copy');
  f.write(f.pc, 'odd/mine (2).txt', 'only here');
  const { code, output } = await f.run();
  assert.equal(code, 1);
  assert.match(output, /odd\/c \(1\)\.txt \(skipped\)/);
  assert.doesNotMatch(output, /mine/);
});

test('a rerun works after the hub branch has advanced', real, async t => {
  const f = fixture(t);
  assert.equal((await f.run()).code, 0);
  const other = path.join(f.root, 'other');
  f.git(f.root, 'clone', '-q', '--no-local', f.bare, other);
  f.commit(other, 'hub moved');
  f.git(other, 'push', '-q', 'origin', 'master');
  const { code, output } = await f.run();
  assert.equal(code, 0, output);
});

test('an entry tracked on the hub stops before origin changes', async t => {
  const f = fixture(t);
  const other = path.join(f.root, 'other');
  f.git(f.root, 'clone', '-q', '--no-local', f.bare, other);
  f.write(other, 'notes.md', 'tracked there');
  f.git(other, 'add', 'notes.md');
  f.commit(other, 'track it');
  f.git(other, 'push', '-q', 'origin', 'master');
  const { code, output } = await f.run();
  assert.equal(code, 1);
  assert.match(output, /tracked by Git on the hub: notes\.md/);
  assert.equal(f.origin(), github);
});

test('the messages say what changes, what differs and what was done', real, async t => {
  const f = fixture(t);
  f.git(f.pc, 'remote', 'set-url', 'origin', 'https://token@github.com/someone/study.git');
  let { output } = await f.run('--dry-run');
  assert.match(output, /would point origin to \S+ \(now github\.com\/someone\/study\)/);
  assert.doesNotMatch(output, /token/);
  assert.match(output, /On the hub: 3 files, 14 B/);
  assert.match(output, /Dry run: nothing was changed\./);

  f.git(f.pc, 'remote', 'set-url', 'origin', github);
  ({ output } = await f.run());
  assert.match(output, /Pulled 3 new files; 3 verified\./);
  ({ output } = await f.run());
  assert.match(output, /Nothing new to pull; 3 verified\./);

  f.write(f.sync, '.unison-paths', 'odd\nnotes.md\nextra\n');
  const result = await f.run();
  assert.equal(result.code, 1);
  assert.match(result.output, /Only on the hub: extra/);
  assert.match(result.output, /Only on this PC: gone/);
  assert.match(result.output, /scp 'lab@hub:projects\/study\/sync\/\.unison-paths' '.*\.unison-paths'/);
});

test('a hub without a manifest says where to put it', async t => {
  const f = fixture(t);
  fs.rmSync(path.join(f.sync, '.unison-paths'));
  const { output } = await f.run();
  assert.match(output, /lab@hub:projects\/study\/sync, one path per line/);
});
