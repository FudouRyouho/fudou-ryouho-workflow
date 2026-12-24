import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox, vals } from './support/cli-sandbox.js';
import { listSnapshots } from '../src/backup.js';

async function threeStates(s) {
  s.write('a.md', '# a\n');
  assert.equal(await s.run(['install', '--file', s.file('a.md'), ...vals]), 0, s.text());
  for (const host of ['n@h', 'm@h']) {
    assert.equal(await s.run(['config', 'set', 'host', host]), 0);
    assert.equal(await s.run(['sync']), 0);
  }
  return listSnapshots(s.data).map((x) => x.id);
}

test('restore --latest refuses when the newest snapshot is damaged, and names it', async (t) => {
  const s = sandbox(t);
  const [newest, older] = await threeStates(s);
  fs.writeFileSync(path.join(s.data, 'backups', newest, 'manifest.json'), '{');
  const before = s.read('a.md');
  assert.equal(await s.run(['restore', '--latest']), 1, s.text());
  assert.ok(s.text().includes(newest), s.text());
  assert.equal(s.read('a.md'), before);
  assert.equal(await s.run(['restore', older]), 0, s.text());
  assert.notEqual(s.read('a.md'), before);
});

test('restore --latest still ignores folders without a manifest', async (t) => {
  const s = sandbox(t);
  await threeStates(s);
  fs.mkdirSync(path.join(s.data, 'backups', '2999-01-01T00-00-00-000Z'));
  s.write('data/backups/zzz/manifest.json', 'not ours');
  assert.equal(await s.run(['restore', '--latest']), 0, s.text());
});

test('uninstall --purge keeps what is not a snapshot inside backups/', async (t) => {
  const s = sandbox(t);
  const ids = await threeStates(s);
  s.write('data/backups/photos.zip', 'x');
  s.write('data/backups/mine/manifest.json', 'x');
  assert.equal(await s.run(['uninstall', '--purge']), 0, s.text());
  assert.equal(s.read('data/backups/photos.zip'), 'x');
  assert.equal(s.read('data/backups/mine/manifest.json'), 'x');
  for (const id of ids) assert.equal(fs.existsSync(path.join(s.data, 'backups', id)), false, id);
  assert.match(s.text(), /kept: .*backups/);
});
