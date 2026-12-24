import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox, vals } from './support/cli-sandbox.js';

const config = (s) => JSON.parse(s.read('data/config.json'));

test('a repeated target is saved once and remove leaves none', async (t) => {
  const s = sandbox(t);
  s.write('a.md', '');
  const a = s.file('a.md');
  assert.equal(await s.run(['install', '--file', a, '--file', a, '--target', 'claude', '--target', 'claude', ...vals]), 0, s.text());
  assert.equal(config(s).targets.length, 2);
  assert.equal(await s.run(['target', 'remove', '--file', a]), 0);
  assert.deepEqual(config(s).targets, [{ name: 'claude' }]);
});

test('duplicates already saved are one target for sync and remove', async (t) => {
  const s = sandbox(t);
  s.write('a.md', '');
  assert.equal(await s.run(['install', '--file', s.file('a.md'), ...vals]), 0, s.text());
  const data = config(s);
  data.targets.push(...data.targets);
  s.write('data/config.json', JSON.stringify(data));
  assert.equal(await s.run(['sync']), 0);
  assert.equal(s.text().split('\n').filter((l) => l.endsWith('a.md')).length, 1, s.text());
  assert.equal(await s.run(['target', 'remove', '--file', s.file('a.md')]), 0);
  assert.deepEqual(config(s).targets, []);
});

// Only Windows treats the two names as one file on the CI runners.
test('the Claude file under another capitalisation is the same target', { skip: process.platform !== 'win32' }, async (t) => {
  const s = sandbox(t);
  s.write('.claude/CLAUDE.md', '');
  assert.equal(await s.run(['install', '--file', s.file('.claude/claude.md'), '--target', 'claude', ...vals]), 0, s.text());
  assert.deepEqual(config(s).targets, [{ name: 'claude' }]);
  const first = s.read('.claude/CLAUDE.md');
  assert.equal(await s.run(['sync']), 0);
  assert.doesNotMatch(s.text(), /updated:/);
  assert.equal(s.read('.claude/CLAUDE.md'), first);
});

test('target add and install refuse a directory', async (t) => {
  const s = sandbox(t);
  s.write('a.md', '');
  const dir = s.file('rules');
  fs.mkdirSync(dir);
  assert.equal(await s.run(['install', '--file', s.file('a.md'), '--file', dir, ...vals]), 1, s.text());
  assert.ok(s.text().includes(`${dir} is a directory`), s.text());
  assert.equal(fs.existsSync(path.join(s.data, 'config.json')), false);
  assert.equal(s.read('a.md'), '');
  assert.equal(await s.run(['install', '--file', s.file('a.md'), ...vals]), 0, s.text());
  assert.equal(await s.run(['target', 'add', '--file', dir]), 1, s.text());
  assert.ok(s.text().includes(`${dir} is a directory`), s.text());
  assert.equal(config(s).targets.length, 1);
});
