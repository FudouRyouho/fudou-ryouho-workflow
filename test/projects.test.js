import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/fudou-ryouho-workflow.js', import.meta.url));

function lab(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'frw-registry-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'data');
  const file = path.join(dir, 'projects.json');
  const env = { ...process.env, HOME: root, USERPROFILE: root, GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'empty'), FUDOU_RYOUHO_WORKFLOW_HOME: dir };
  const git = (...args) => execFileSync('git', args, { cwd: root, env, stdio: 'pipe' });
  function repo(name, origin) {
    const folder = path.join(root, name);
    git('init', '-q', '-b', 'master', folder);
    if (origin) git('-C', folder, 'remote', 'add', 'origin', origin);
    return folder;
  }
  function run(args, code = 0, cwd = root) {
    const result = spawnSync(process.execPath, [bin, 'project', ...args], { cwd, env, encoding: 'utf8' });
    assert.equal(result.stderr, '');
    assert.equal(result.status, code, result.stdout);
    return result.stdout;
  }
  const json = (...args) => JSON.parse(run([...args, '--json']));
  return { root, dir, file, env, git, repo, run, json };
}

test('local project registration is idempotent and independent of CLI config, manifest and origin', t => {
  const { repo, file, run, json } = lab(t);
  const folder = repo('inactive');
  run(['add'], 0, folder);
  run(['add', folder]);
  assert.deepEqual(json('list').projects, [
    { name: 'inactive', path: folder, enabled: true, kind: 'checkout', origin: false, manifest: false },
  ]);
  run(['disable', 'inactive']);
  assert.equal(json('show', folder).enabled, false);
  run(['enable', folder]);
  assert.equal(json('show', 'inactive').enabled, true);
  fs.renameSync(folder, folder + '-moved');
  assert.equal(json('list').projects[0].kind, 'missing');
  assert.equal(fs.existsSync(path.join(folder + '-moved', '.git')), true);
  fs.writeFileSync(file, '{invalid');
  assert.match(run(['add', folder + '-moved'], 1), /registry/i);
  assert.equal(fs.readFileSync(file, 'utf8'), '{invalid');
});

test('discovery previews immediate candidates and exclusions, remembers roots and disabled entries', t => {
  const { repo, root, file, git, run, json } = lab(t);
  const one = path.join(root, 'one');
  const two = path.join(root, 'two');
  const folder = repo('one/study');
  repo('two/study');
  repo('two/group/nested');
  git('init', '--bare', '-q', path.join(one, 'bare.git'));
  git('-C', folder, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid',
    'commit', '-qm', 'base', '--allow-empty');
  git('-C', folder, 'worktree', 'add', '-q', '--detach', path.join(two, 'linked'));
  const preview = json('discover', one, two);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(preview.projects.map(p => p.kind).sort(), ['bare', 'checkout', 'checkout', 'worktree']);
  assert.equal(preview.projects.filter(p => p.ambiguous).length, 2);
  run(['discover', one, two, '--apply']);
  assert.match(run(['disable', 'study'], 1), /ambiguous/i);
  run(['disable', folder]);
  run(['discover', '--apply']);
  const saved = json('list');
  assert.deepEqual(saved.roots, [one, two]);
  assert.equal(saved.projects.length, 2);
  assert.equal(saved.projects.find(p => p.path === folder).enabled, false);
  assert.match(run(['add', path.join(one, 'bare.git')], 1), /bare/);
  assert.match(run(['add', path.join(two, 'linked')], 1), /worktree/);
});

test('same origin blocks name-only selection and never discloses the URL', t => {
  const { repo, run } = lab(t);
  const url = 'https://user:secret@example.invalid/team/private.git';
  for (const name of ['one', 'two']) run(['add', repo(name, url), '--name', name]);
  assert.doesNotMatch(run(['list', '--json']), /secret|example.invalid/);
  assert.match(run(['show', 'one'], 1), /ambiguous/i);
});
