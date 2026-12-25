import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const entries = ['context.md', 'design', 'AGENTS.md', 'odd', 'local notes'];
const manifest = '# Private files\n\n' + entries.join('\n') + '\n';
const installed = spawnSync('unison', ['-version'], { encoding: 'utf8' }).stdout?.includes('2.54.0');
const real = { skip: installed ? false : 'Requires Unison 2.54.0' };

function snapshot(root) {
  const digest = createHash('sha256');
  for (const name of fs.readdirSync(root, { recursive: true }).sort()) {
    const file = path.join(root, name);
    const stat = fs.statSync(file);
    digest.update(name);
    if (stat.isFile()) digest.update(String(stat.mtimeMs)).update(fs.readFileSync(file));
  }
  return digest.digest('hex');
}

function fixture(t) {
  const previous = process.cwd();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-private-'));
  t.after(() => {
    process.chdir(previous);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const pc = path.join(root, 'pc');
  const hub = path.join(root, 'hub');
  const replica = path.join(hub, 'projects/study/sync');
  const archive = path.join(root, 'state');
  for (const dir of [pc, replica, archive]) fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, UNISON: archive, HOME: root, USERPROFILE: root,
    GIT_CONFIG_GLOBAL: path.join(root, 'global.config'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file', FUDOU_RYOUHO_WORKFLOW_HOME: root };
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n');
  const git = (...args) => execFileSync('git', args, { cwd: pc, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'master');
  git('remote', 'add', 'origin', 'lab@hub:projects/study/study.git');
  const sh = process.platform === 'win32'
    ? path.resolve(git('--exec-path'), '../../../bin/sh.exe') : 'sh';
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({
    values: { host: 'lab@hub', hubHome: '~', unisonRemote: '/bin/sh' }, targets: [],
  }));
  process.chdir(pc);
  fs.writeFileSync('.gitignore', ['.unison-paths', ...entries].join('\n') + '\n');
  fs.writeFileSync('.unison-paths', manifest);
  const remote = path.join(replica, '.unison-paths');
  fs.writeFileSync(remote, manifest);
  const posix = p => p.replaceAll('\\', '/');
  let previews = 0;
  function seed() {
    for (const dir of ['design', 'odd', 'local notes']) fs.mkdirSync(dir);
    for (const file of ['design/item', 'odd/note', 'context.md', 'AGENTS.md']) fs.writeFileSync(file, 'base');
    execFileSync('unison', ['-root', posix(pc), '-root', posix(replica), '-ui', 'text',
      '-batch', '-log=false', ...['.unison-paths', ...entries].flatMap(p => ['-path', p])],
    { env, stdio: 'pipe', timeout: 15000 });
  }
  const shell = input => execFileSync(sh, ['-s'], {
    cwd: hub, env: { ...env, HOME: hub, UNISON: archive, TMPDIR: root },
    input: 'HOME=$PWD\n' + input, encoding: 'utf8', stdio: 'pipe',
  });
  function preview(args, opts) {
    previews++;
    // Replace only the SSH root: local Unison now reads both archives from the snapshot.
    const i = args.findIndex(a => a.startsWith('ssh://lab@hub/'));
    assert.notEqual(i, -1);
    assert.notEqual(opts.env.UNISON, archive);
    args[i] = posix(replica);
    return spawnSync('unison', args, opts);
  }
  async function check(code, pattern, run = preview, combined = false, gitResult) {
    const before = snapshot(root);
    const lines = [];
    const actual = await main(combined ? ['status'] : ['status', 'unison'], { env, home: root, statusSSH: (host, script) => {
      assert.equal(host, 'lab@hub');
      if (script.includes('git rev-list')) {
        assert.ok(combined);
        return gitResult ?? 'missing';
      }
      return shell(script);
    }, statusPreview: run, log: line => lines.push(line) });
    const out = lines.join('\n');
    assert.equal(actual, code, out);
    assert.match(out, pattern);
    // Only the two Git exclusion errors name paths: the owner needs them to fix it.
    const rest = out.replace(/^ *Files +Not checked — .*(tracked by|not ignored by) Git: .*$/m, '');
    if (!combined) assert.doesNotMatch(rest, /AGENTS\.md|context\.md|odd\/|design\/|GitHub|---->|<----/);
    assert.equal(snapshot(root), before);
    return out;
  }
  return { root, env, remote, replica, archive, check, seed, git, shell, previews: () => previews };
}

test('manifest mismatch, absence and unsafe paths stop before preview', async t => {
  const f = fixture(t);
  fs.writeFileSync(f.remote, 'odd\n');
  await f.check(2, /Divergent\n.*Not checked — manifest mismatch/);
  fs.unlinkSync(f.remote);
  await f.check(2, /hub manifest missing/i);
  fs.writeFileSync(f.remote, '../outside\n');
  await f.check(2, /invalid hub manifest/i);
  fs.unlinkSync('.unison-paths');
  await f.check(2, /local manifest missing/i);
  fs.writeFileSync('.unison-paths', '# empty\n');
  await f.check(2, /invalid local manifest/i);
  assert.equal(f.previews(), 0);
});

test('tracked private paths and missing history are not a clean result', async t => {
  const f = fixture(t);
  await f.check(2, /history/i);
  fs.writeFileSync('context.md', 'private');
  f.git('add', '-f', 'context.md');
  await f.check(2, /tracked by Git: context\.md/);
  f.git('rm', '-q', '--cached', 'context.md');
  fs.writeFileSync('.unison-paths', fs.readFileSync('.unison-paths', 'utf8') + 'loose\n');
  fs.writeFileSync(f.remote, fs.readFileSync('.unison-paths'));
  await f.check(2, /not ignored by Git: loose/);
  assert.equal(f.previews(), 0);
});

test('unexpected prompts and failures do not imply synchronized replicas', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.archive, 'ar' + 'a'.repeat(32)), 'dummy');
  for (const stdout of ['Press return to continue.', 'unknown output']) {
    await f.check(2, /Not checked — .*\(exit code 3\)$/, () => ({ status: 3, stdout, stderr: 'Terminated!' }));
  }
  let limit;
  await f.check(2, /Unison preview timed out after 600 s$/, (args, opts) => {
    limit = opts.timeout;
    return { status: null, stdout: '', stderr: '', error: { code: 'ETIMEDOUT' } };
  });
  assert.equal(limit, 600000);
  // Compare as the sync command does: reading every file takes minutes.
  let sentArgs;
  await f.check(2, /Not checked/, args => {
    sentArgs = args;
    return { status: 3, stdout: '', stderr: '' };
  });
  assert.ok(!sentArgs.includes('-fastcheck'), sentArgs.join(' '));
  await f.check(2, /Unison preview failed \(ENOBUFS\)$/, () => ({ status: null, stdout: '', stderr: '', error: { code: 'ENOBUFS' } }));
});

test('study: clean, excluded, mixed, repeat, deletion and no file details', real, async t => {
  const f = fixture(t);
  f.seed();
  fs.writeFileSync('.gitignore', '.unison-paths\ncontext.md\ndesign/*\nAGENTS.md\n/odd/\nlocal notes\n');
  fs.writeFileSync('odd/data.sqlite3', 'ignored');
  fs.writeFileSync('design/setup.exe', 'ignored');
  fs.mkdirSync('odd/node_modules');
  fs.writeFileSync('odd/node_modules/a', 'ignored');
  fs.writeFileSync('outside', 'not selected');
  fs.writeFileSync('odd/.env.local', 'SECRET=1');
  await f.check(0, /Files +Synchronized/);
  fs.appendFileSync('.gitignore', '!design/public.txt\n');
  fs.writeFileSync('design/public.txt', 'not ignored');
  const before = f.previews();
  await f.check(2, /not ignored by Git: design\/public\.txt/);
  assert.equal(f.previews(), before);
  fs.unlinkSync('design/public.txt');
  fs.writeFileSync('local notes/new file', 'PC addition');
  await f.check(0, /↑ 1 +↓ 0 +Conflicts: 0/);
  fs.unlinkSync('local notes/new file');
  fs.writeFileSync('context.md', 'PC edit');
  await f.check(0, /↑ 1 +↓ 0 +Conflicts: 0/);
  fs.writeFileSync(path.join(f.replica, 'odd/new'), 'hub addition');
  fs.writeFileSync('AGENTS.md', 'PC change');
  fs.writeFileSync(path.join(f.replica, 'AGENTS.md'), 'hub change');
  const mixed = /↑ 1 +↓ 1 +Conflicts: 1/;
  assert.equal(await f.check(0, mixed), await f.check(0, mixed));
  fs.unlinkSync(path.join(f.replica, 'odd/note'));
  await f.check(0, /↑ 1 +↓ 2 +Conflicts: 1/);
});

// Git's ssh.exe parses its command line as MSYS programs do, unlike the Windows ssh.
const gitSh = process.platform === 'win32' &&
  path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../usr/bin/sh.exe');
const node = { name: 'a native ssh', sshcmd: process.execPath,
  stub: "require('fs').writeFileSync('argv.txt', process.argv.slice(2).join('\\n'))" };
const msys = { name: "Git's ssh", sshcmd: gitSh, stub: 'printf "%s\\n" "$@" > argv.txt', skip: !gitSh || !fs.existsSync(gitSh) };

for (const ssh of [node, msys]) test('Unison SSH invocation reaches the hub unchanged through ' + ssh.name, { ...real, ...(ssh.skip && { skip: 'Git for Windows only' }) }, async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.archive, 'ar' + 'a'.repeat(32)), 'fixture');
  // For a host without a user, Unison invokes sshcmd with the host as argv[1].
  // The stand-in reads that local file instead of opening any connection.
  fs.writeFileSync('hubstub', ssh.stub);
  // MSYS programs expand wildcards in their arguments against the local folder.
  fs.writeFileSync('notes (1)', 'a local file that ends like a case pattern');
  let command, sent;
  await f.check(2, /Not checked/, (args, opts) => {
    args[args.indexOf('-root', 1) + 1] = 'ssh://hubstub/replica';
    sent = args[args.indexOf('-servercmd') + 1];
    const r = spawnSync('unison', [...args, '-sshcmd', ssh.sshcmd], opts);
    try {
      const argv = fs.readFileSync('argv.txt', 'utf8').split('\n').filter(Boolean);
      command = argv.slice(argv.indexOf('set')).join(' ');
    } finally {
      fs.rmSync('argv.txt', { force: true });
    }
    return r;
  });
  assert.ok(command.startsWith(sent + ' -server '), command);
  // /bin/sh stands in for the configured server binary in this fixture.
  const probe = command.slice(0, command.indexOf(' -server ')) +
    ' -c \'test "$UNISON" != "$ORIGINAL" && test -f "$UNISON/ar' + 'a'.repeat(32) +
    '" && echo "$UNISON"\'';
  // The history folder holds a space, as a hub path may; forward slashes because
  // the stand-in hub runs on this PC.
  assert.equal(f.shell('set -eu; h="$PWD/unison history"; mkdir -p "$h"; touch "$h/ar' + 'a'.repeat(32) +
    '"; export UNISON="$h" ORIGINAL="$h"; d=$(' + probe + '); test -n "$d" && test ! -e "$d" && echo cleaned').trim(), 'cleaned');
});

test('combined summary preserves both sections and reports partial evidence', real, async t => {
  const f = fixture(t);
  f.git('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid', 'commit', '-qm', 'base', '--allow-empty');
  const graph = '0\t0\n' + f.git('rev-parse', 'HEAD');
  f.seed();
  const clean = await f.check(0, /Files +Synchronized/, undefined, true, graph);
  assert.match(clean, /PC ↔ Hub +↑ 0 commits/);
  assert.equal(clean.match(/Project:/g).length, 1);
  fs.writeFileSync('context.md', 'local addition');
  const partial = await f.check(2, /Missing hub branch/, undefined, true);
  assert.match(partial, /Files +↑ 1 +↓ 0/);
  const standalone = await f.check(0, /Files +↑ 1 +↓ 0/);
  const mixed = await f.check(0, /Files +↑ 1 +↓ 0/, undefined, true, graph);
  assert.equal(mixed.split('Unison\n')[1], standalone.split('Unison\n')[1]);
  fs.writeFileSync(f.remote, 'odd\n');
  const drift = await f.check(2, /Not checked — manifest mismatch/, undefined, true, graph);
  assert.match(drift, /Hub ↔ GitHub +↑ 0 commits/);
});

test('absolute hubHome keeps the preview inside the configured lab home', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.archive, 'ar' + 'a'.repeat(32)), 'dummy');
  const cfg = path.join(f.root, 'config.json');
  const config = JSON.parse(fs.readFileSync(cfg));
  config.values.hubHome = '/tmp/workflow-lab';
  fs.writeFileSync(cfg, JSON.stringify(config));
  const prev = process.cwd();
  const seen = [];
  await main(['status', 'unison'], {
    home: f.root, env: { FUDOU_RYOUHO_WORKFLOW_HOME: f.root, UNISON: f.archive },
    statusSSH: () => Buffer.from(manifest).toString('base64'),
    statusPreview: args => {
      seen.push(args[args.indexOf('-servercmd') + 1]);
      return { status: 3, stderr: '', stdout: '' };
    }, log: () => {},
  });
  assert.equal(process.cwd(), prev);
  assert.match(seen[0], /src=\/tmp\/workflow-lab\/\.unison;/);
});

// `git commit` starts maintenance in the background, and its lock files come and go
// while snapshot() reads the folder.
test('the git of the fixture starts no background maintenance', (t) => {
  const { root, env, git } = fixture(t);
  env.GIT_TRACE = path.join(root, 'trace.log');
  git('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid', 'commit', '-qm', 'traced', '--allow-empty');
  assert.doesNotMatch(fs.readFileSync(env.GIT_TRACE, 'utf8'), /maintenance run|gc --auto/);
});
