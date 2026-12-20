import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomic } from '../src/atomic-write.js';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frw atomic '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('creates a new file and replaces an existing one without leftovers', t => {
  const dir = folder(t);
  const file = path.join(dir, 'rules.md');
  writeFileAtomic(file, 'one\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\n');
  writeFileAtomic(file, 'two\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'two\n');
  assert.deepEqual(fs.readdirSync(dir), ['rules.md']);
});

test('a failure while replacing leaves the original untouched and no temporary file', t => {
  const dir = folder(t);
  const file = path.join(dir, 'rules.md');
  fs.writeFileSync(file, 'original\n');
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('disk full'); };
  try {
    assert.throws(() => writeFileAtomic(file, 'new\n'), /disk full/);
  } finally { fs.renameSync = rename; }
  assert.equal(fs.readFileSync(file, 'utf8'), 'original\n');
  assert.deepEqual(fs.readdirSync(dir), ['rules.md']);
});

test('keeps the mode of an existing file and applies the requested one to a new file', { skip: process.platform === 'win32' }, t => {
  const dir = folder(t);
  const existing = path.join(dir, 'existing');
  fs.writeFileSync(existing, 'a', { mode: 0o640 });
  fs.chmodSync(existing, 0o640);
  writeFileAtomic(existing, 'b', { mode: 0o600 });
  assert.equal(fs.statSync(existing).mode & 0o777, 0o640);
  const created = path.join(dir, 'created');
  writeFileAtomic(created, 'c', { mode: 0o600 });
  assert.equal(fs.statSync(created).mode & 0o777, 0o600);
});

test('writes through a symbolic link instead of replacing it', { skip: process.platform === 'win32' }, t => {
  const dir = folder(t);
  const real = path.join(dir, 'real.md');
  const link = path.join(dir, 'link.md');
  fs.writeFileSync(real, 'old');
  fs.symlinkSync(real, link);
  writeFileAtomic(link, 'new');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(real, 'utf8'), 'new');
});

test('saveConfig keeps the previous config when the swap fails', async t => {
  const { saveConfig, configPath } = await import('../src/config.js');
  const dir = folder(t);
  saveConfig(dir, { values: { host: 'a@b' }, targets: [] });
  const before = fs.readFileSync(configPath(dir), 'utf8');
  const rename = fs.renameSync;
  fs.renameSync = () => { throw new Error('disk full'); };
  try {
    assert.throws(() => saveConfig(dir, { values: { host: 'c@d' }, targets: [] }), /disk full/);
  } finally { fs.renameSync = rename; }
  assert.equal(fs.readFileSync(configPath(dir), 'utf8'), before);
  assert.deepEqual(fs.readdirSync(dir), ['config.json']);
});
