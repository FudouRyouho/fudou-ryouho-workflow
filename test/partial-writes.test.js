import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { listSnapshots } from '../src/backup.js';
import { designFolders } from '../src/design/folders.js';
import { failOn } from './support/fail-on.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-part-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const out = [];
  const run = async (argv) => {
    out.length = 0;
    return main(argv, {
      env: { FUDOU_RYOUHO_WORKFLOW_HOME: data }, home: root, platform: 'linux', log: (m) => out.push(m), interactive: false,
      ask: async () => { throw new Error('no prompt expected'); },
      version: '0.1.0', fetchLatest: async () => 'v0.1.0', run: () => 'unison version 2.54.0\n',
    });
  };
  const file = (name) => path.join(root, name);
  const read = (name) => fs.readFileSync(file(name), 'utf8');
  const text = () => out.join('\n');
  // Two targets holding the block for u@h, and a config that now says n@h.
  const stale = async () => {
    for (const name of ['a.md', 'b.md']) fs.writeFileSync(file(name), `# ${name}\n`);
    assert.equal(await run(['install', '--file', file('a.md'), '--file', file('b.md'), ...vals]), 0, text());
    assert.equal(await run(['config', 'set', 'host', 'n@h']), 0, text());
  };
  const latest = () => listSnapshots(data)[0].id;
  return { root, data, run, file, read, text, stale, latest, config: path.join(data, 'config.json') };
}

const has = (s, line) => assert.ok(s.text().split('\n').includes(line), `missing "${line}" in:\n${s.text()}`);

for (const [command, argv] of [['sync', ['sync']], ['upgrade --sync', ['upgrade', '--sync']]]) {
  test(`${command} stopped halfway says what changed and how to undo it`, async (t) => {
    const s = sandbox(t);
    await s.stale();
    const before = s.read('a.md');
    const restore = failOn(t, 'renameSync', 'b.md');
    assert.equal(await s.run(argv), 1, s.text());
    restore();
    assert.match(s.text(), /Error: could not change .*b\.md: boom/);
    has(s, 'Changed before the failure:');
    has(s, `  updated: ${s.file('a.md')}`);
    has(s, 'Not changed:');
    has(s, `  ${s.file('b.md')}`);
    has(s, `Undo with: fudou-ryouho-workflow restore ${s.latest()}`);
    assert.equal(await s.run(['restore', s.latest()]), 0, s.text());
    assert.equal(s.read('a.md'), before);
  });
}

test('a failure on the first write says nothing was changed', async (t) => {
  const s = sandbox(t);
  await s.stale();
  failOn(t, 'renameSync', 'a.md');
  assert.equal(await s.run(['sync']), 1);
  has(s, 'Nothing was changed.');
  has(s, `  ${s.file('b.md')}`);
  assert.doesNotMatch(s.text(), /Undo with/);
});

test('the report names the created files restore does not remove', async (t) => {
  const s = sandbox(t);
  failOn(t, 'renameSync', 'b.md');
  assert.equal(await s.run(['install', '--file', s.file('new.md'), '--file', s.file('b.md'), ...vals]), 1, s.text());
  has(s, '"restore" does not remove the files this run created:');
  has(s, `  ${s.file('new.md')}`);
  has(s, 'No snapshot was taken, so "restore" cannot undo this run.');
});

test('install that cannot save the config lists the targets already changed', async (t) => {
  const s = sandbox(t);
  await s.stale();
  failOn(t, 'renameSync', 'config.json');
  assert.equal(await s.run(['install']), 1, s.text());
  assert.match(s.text(), /Error: could not change .*config\.json: boom/);
  has(s, `  updated: ${s.file('a.md')}`);
  has(s, `  updated: ${s.file('b.md')}`);
  has(s, `  ${s.config}`);
  has(s, `Undo with: fudou-ryouho-workflow restore ${s.latest()}`);
});

test('restore stopped halfway names the pre-restore snapshot', async (t) => {
  const s = sandbox(t);
  await s.stale();
  assert.equal(await s.run(['sync']), 0);
  const source = s.latest();
  failOn(t, 'renameSync', 'b.md');
  assert.equal(await s.run(['restore', source]), 1, s.text());
  has(s, `  restored: ${s.file('a.md')}`);
  has(s, `  ${s.file('b.md')}`);
  assert.notEqual(s.latest(), source);
  has(s, `Undo with: fudou-ryouho-workflow restore ${s.latest()}`);
});

test('uninstall stopped halfway says what changed and how to undo it', async (t) => {
  const s = sandbox(t);
  await s.stale();
  failOn(t, 'renameSync', 'b.md');
  assert.equal(await s.run(['uninstall']), 1, s.text());
  has(s, `  removed: ${s.file('a.md')}`);
  has(s, `  ${s.file('b.md')}`);
  has(s, `Undo with: fudou-ryouho-workflow restore ${s.latest()}`);
});

test('uninstall --purge stopped on the backups still names the snapshot, which may be partly gone', async (t) => {
  const s = sandbox(t);
  await s.stale();
  const before = s.read('a.md');
  const undo = failOn(t, 'rmSync', 'backups');
  assert.equal(await s.run(['uninstall', '--purge']), 1, s.text());
  undo();
  has(s, '"restore" does not bring back what was deleted:');
  has(s, `  ${s.config}`);
  has(s, `  ${path.join(s.data, 'backups')}`);
  has(s, 'The backups were being deleted, so part of that snapshot may be gone; "restore" checks it before writing.');
  has(s, `Undo with: fudou-ryouho-workflow restore ${s.latest()}`);
  assert.equal(await s.run(['restore', s.latest()]), 0, s.text());
  assert.equal(s.read('a.md'), before);
});

test('uninstall --purge stopped after deleting the backups says restore cannot undo it', async (t) => {
  const s = sandbox(t);
  await s.stale();
  const engine = designFolders(s.data).contents.current;
  fs.mkdirSync(engine, { recursive: true });
  failOn(t, 'rmSync', path.basename(engine));
  assert.equal(await s.run(['uninstall', '--purge']), 1, s.text());
  has(s, 'The backups were deleted, so "restore" cannot undo this run.');
  assert.doesNotMatch(s.text(), /Undo with/);
});
