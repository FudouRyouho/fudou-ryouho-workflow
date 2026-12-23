import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { checkCli, checkUnison } from '../src/upgrade.js';
import { compareVersions } from '../src/release.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/opt/unison-2.54.0/unison', '--hub-home', '/home/hubuser'];

function sandbox(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-up-'));
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: path.join(root, 'data') };
  const out = [];
  const calls = [];
  const run = (args, io = {}) => main(args, {
    env, home: root, platform: 'linux', log: (m) => out.push(m),
    ask: async () => { throw new Error('no prompt expected'); },
    version: '0.1.0',
    fetchLatest: async () => 'v0.1.0',
    run: (cmd, a) => { calls.push([cmd, ...a]); return 'unison version 2.54.0\n'; },
    ...extra, ...io,
  });
  return { root, env, out, calls, run, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('compareVersions orders numerically and ignores a v prefix', () => {
  assert.equal(compareVersions('v0.10.0', '0.9.0'), 1);
  assert.equal(compareVersions('0.1.0', 'v0.1.0'), 0);
  assert.equal(compareVersions('0.1.0', '0.1.1'), -1);
});

test('upgrade reports an up-to-date CLI', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['upgrade']), 0);
    assert.ok(s.out.some((l) => /cli: 0\.1\.0.*up to date/.test(l)));
  } finally { s.rm(); }
});

test('upgrade reports a newer release and prints the install command, without running it', async () => {
  const s = sandbox({ fetchLatest: async () => 'v0.2.0' });
  try {
    assert.equal(await s.run(['upgrade']), 0);
    assert.ok(s.out.some((l) => /update available: 0\.2\.0/.test(l)));
    assert.ok(s.out.some((l) => l.includes('npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.2.0')));
    assert.ok(!s.calls.some(([c]) => c === 'npm'));
  } finally { s.rm(); }
});

test('a failed release check is reported and is not fatal', async () => {
  const s = sandbox({ fetchLatest: async () => { throw new Error('offline'); } });
  try {
    assert.equal(await s.run(['upgrade']), 0);
    assert.ok(s.out.some((l) => /could not check.*offline/.test(l)));
  } finally { s.rm(); }
});

test('unison: compares the local version with the one in the configured remote path', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    s.out.length = 0;
    await s.run(['upgrade']);
    assert.ok(s.out.some((l) => /unison: 2\.54\.0.*matches/.test(l)));
    s.out.length = 0;
    await s.run(['upgrade'], { run: () => 'unison version 2.53.0\n' });
    assert.ok(s.out.some((l) => /unison: 2\.53\.0.*expected 2\.54\.0/.test(l)));
    s.out.length = 0;
    await s.run(['upgrade'], { run: () => { throw new Error('ENOENT'); } });
    assert.ok(s.out.some((l) => /unison: not found/.test(l)));
  } finally { s.rm(); }
});

test('upgrade never contacts the hub', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    await s.run(['upgrade']);
    assert.ok(!s.calls.some(([c]) => c === 'ssh'));
    assert.ok(s.calls.every(([c]) => c === 'unison'));
  } finally { s.rm(); }
});

test('upgrade without --sync writes nothing; with --sync it syncs after the check', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    const file = path.join(s.root, '.claude', 'CLAUDE.md');
    fs.writeFileSync(file, '# mine\n');
    await s.run(['upgrade']);
    assert.equal(fs.readFileSync(file, 'utf8'), '# mine\n');
    s.out.length = 0;
    assert.equal(await s.run(['upgrade', '--sync']), 0);
    assert.ok(fs.readFileSync(file, 'utf8').includes('fudou-ryouho-workflow:sync-bare'));
    assert.ok(s.out.findIndex((l) => /^cli:/.test(l)) < s.out.findIndex((l) => /^(updated|created):/.test(l)));
  } finally { s.rm(); }
});

test('upgrade --sync without config fails with the install hint', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['upgrade', '--sync']), 1);
    assert.ok(s.out.some((l) => /install/.test(l)));
  } finally { s.rm(); }
});

test('checkCli and checkUnison return data and print nothing', async () => {
  const fetchOk = (tag) => async () => tag;
  assert.deepEqual(await checkCli({ current: '0.1.0', slug: 'o/r', fetchLatest: fetchOk('v0.2.0') }),
    { current: '0.1.0', latest: '0.2.0', updateAvailable: true, command: 'npm install -g github:o/r#v0.2.0' });
  assert.deepEqual(await checkCli({ current: '0.2.0', slug: 'o/r', fetchLatest: fetchOk('v0.2.0') }),
    { current: '0.2.0', latest: '0.2.0', updateAvailable: false });
  assert.deepEqual(await checkCli({ current: '0.1.0', slug: 'o/r', fetchLatest: async () => { throw new Error('offline'); } }),
    { current: '0.1.0', error: 'offline' });
  const run = () => 'unison version 2.54.0\n';
  assert.deepEqual(checkUnison({ run, unisonRemote: '/opt/unison-2.54.0/unison' }), { found: true, local: '2.54.0', expected: '2.54.0' });
  assert.deepEqual(checkUnison({ run, unisonRemote: '/opt/unison' }), { found: true, local: '2.54.0', expected: undefined });
  assert.deepEqual(checkUnison({ run: () => { throw new Error('ENOENT'); }, unisonRemote: '' }), { found: false });
});
