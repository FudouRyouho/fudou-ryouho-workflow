import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listSnapshots } from '../src/backup.js';
import { designFolders } from '../src/design/folders.js';
import { sandbox, vals } from './support/cli-sandbox.js';
import { failOn } from './support/fail-on.js';

const installed = async (s, content = '# a\n') => {
  s.write('a.md', content);
  assert.equal(await s.run(['install', '--file', s.file('a.md'), ...vals]), 0, s.text());
};

test('restore --latest twice changes nothing the second time, and the pre-restore is restored by id', async (t) => {
  const s = sandbox(t);
  await installed(s);
  const block = s.read('a.md');
  assert.equal(await s.run(['restore', '--latest']), 0, s.text());
  const preRestore = /pre-restore snapshot: (\S+) \(restore it by id to undo\)/.exec(s.text())?.[1];
  assert.ok(preRestore, s.text());
  const count = listSnapshots(s.data).length;
  assert.equal(await s.run(['restore', '--latest']), 0, s.text());
  assert.equal(s.read('a.md'), '# a\n');
  assert.equal(listSnapshots(s.data).length, count);
  assert.equal(await s.run(['restore', preRestore]), 0, s.text());
  assert.equal(s.read('a.md'), block);
});

test('install, sync and uninstall keep each line ending and trailing spaces outside the block', async (t) => {
  const s = sandbox(t);
  const original = 'one\r\ntwo\nhard break  \nlast\n';
  await installed(s, original);
  assert.ok(s.read('a.md').startsWith(original), JSON.stringify(s.read('a.md')));
  s.write('a.md', `${s.read('a.md')}after\ntail  `);
  assert.equal(await s.run(['config', 'set', 'host', 'n@h']), 0, s.text());
  assert.equal(await s.run(['sync']), 0, s.text());
  assert.ok(s.read('a.md').startsWith(original));
  assert.ok(s.read('a.md').endsWith('-->\r\nafter\ntail  '), JSON.stringify(s.read('a.md').slice(-60)));
  assert.equal(await s.run(['uninstall']), 0, s.text());
  assert.equal(s.read('a.md'), `${original}\r\nafter\ntail  `); // the blank line before the block stays when text follows
});

test('a file without a final newline gains only that newline', async (t) => {
  for (const [original, eol] of [['a\nlast  ', '\n'], ['a\r\nlast\t', '\r\n']]) {
    const s = sandbox(t);
    await installed(s, original);
    assert.equal(await s.run(['uninstall']), 0, s.text());
    assert.equal(s.read('a.md'), original + eol);
  }
});

test('restore says that the files a run recreated stay', async (t) => {
  const s = sandbox(t);
  await installed(s);
  assert.equal(await s.run(['config', 'set', 'host', 'n@h']), 0, s.text());
  assert.equal(await s.run(['sync']), 0, s.text());
  fs.rmSync(s.file('a.md'));
  s.write('b.md', '# b\n');
  assert.equal(await s.run(['restore', '--latest']), 0, s.text());
  assert.ok(!s.text().includes('pre-restore'), s.text());
  assert.match(s.text(), /"restore" does not remove the files it recreated/);
});

test('uninstall --purge stopped halfway keeps config.json, so running it again finishes', async (t) => {
  const s = sandbox(t);
  await installed(s);
  const engine = designFolders(s.data).contents.current;
  fs.mkdirSync(engine, { recursive: true });
  const undo = failOn(t, 'rmSync', path.basename(engine));
  assert.equal(await s.run(['uninstall', '--purge']), 1, s.text());
  undo();
  assert.ok(fs.existsSync(path.join(s.data, 'config.json')), s.text());
  assert.equal(await s.run(['uninstall', '--purge']), 0, s.text());
  assert.equal(fs.existsSync(s.data), false, s.text());
});

test('a --purge that fails first on the backups does not claim nothing changed', async (t) => {
  const s = sandbox(t);
  await installed(s);
  assert.equal(await s.run(['uninstall']), 0, s.text());
  const undo = failOn(t, 'rmSync', 'backups');
  assert.equal(await s.run(['uninstall', '--purge']), 1, s.text());
  undo();
  assert.ok(!s.text().includes('Nothing was changed.'), s.text());
  assert.match(s.text(), /The backups were being deleted, so some of them may be gone\./);
});
