import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-opt-'));
  const out = [];
  const run = (args) => main(args, {
    env: { FUDOU_RYOUHO_WORKFLOW_HOME: path.join(root, 'data') }, home: root, platform: 'linux', log: (m) => out.push(m),
    ask: async () => { throw new Error('no prompt expected'); }, interactive: false,
    version: '0.1.0', fetchLatest: async () => 'v0.1.0', run: () => 'unison version 2.54.0\n',
  });
  const files = () => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name)).sort()
    .map((file) => [path.relative(root, file), crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')]));
  return { root, out, run, files, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('a command refuses the options it does not use, and writes nothing', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  const refused = async (command, option, ...rest) => {
    const name = command === 'backup' ? 'backup list' : command;
    const before = s.files();
    s.out.length = 0;
    assert.equal(await s.run([command, ...rest, option]), 1, [command, ...rest, option].join(' '));
    assert.match(s.out.join('\n'), new RegExp(`Error: "${name}" does not accept "${option}"`));
    assert.deepEqual(s.files(), before, command + ' ' + option + ' wrote something');
  };
  await refused('install', '--dry-run', '--target', 'claude', ...vals);
  assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0, s.out.join('\n'));
  assert.equal(await s.run(['config', 'set', 'host', 'new@h']), 0);
  await refused('install', '--dry-run');
  await refused('install', '--purge');
  await refused('upgrade', '--dry-run', '--sync');
  await refused('sync', '--purge');
  await refused('uninstall', '--latest', '--dry-run');
  await refused('backup', '--purge', 'list');
  await refused('restore', '--purge', '--latest');
});

test('every option in the help is still accepted', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  const file = path.join(s.root, 'rules.md');
  for (const args of [
    ['install', '--target', 'claude', '--file', file, ...vals], ['sync'], ['sync', '--dry-run'], ['backup', 'list'],
    ['upgrade'], ['upgrade', '--json'], ['upgrade', '--sync'], ['uninstall', '--dry-run', '--purge', '--target', 'claude', '--file', file],
    ['uninstall'], ['restore', '--latest', '--dry-run'], ['restore', '--latest'], ['uninstall', '--purge'],
  ]) assert.equal(await s.run(args), 0, args.join(' ') + '\n' + s.out.join('\n'));
});

test('an option without a value, or followed by another option, is refused and nothing is written', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  const refused = async (argv, option) => {
    const before = s.files();
    s.out.length = 0;
    assert.equal(await s.run(argv), 1, argv.join(' '));
    assert.ok(s.out.join('\n').includes(`Error: "${option}" needs a value.`), argv.join(' ') + ': ' + s.out.join('\n'));
    assert.deepEqual(s.files(), before, argv.join(' ') + ' wrote something');
  };
  assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0, s.out.join('\n'));
  for (const option of ['--host', '--gh-user', '--unison-remote', '--hub-home', '--target', '--file']) {
    await refused(['install', option], option);
    await refused(['install', option, ''], option);
    await refused(['install', option, '--purge'], option);
  }
  await refused(['install', '--host', '--dry-run'], '--host');
  await refused(['uninstall', '--file', '--dry-run'], '--file');
  await refused(['uninstall', '--target'], '--target');
  for (const sub of ['add', 'remove']) {
    await refused(['target', sub, '--file'], '--file');
    await refused(['target', sub, '--file', '--dry-run'], '--file');
  }
  await refused(['flow', 'push', '--expect', '--dry-run'], '--expect');
  await refused(['flow', 'push', '--expect'], '--expect');
  await refused(['flow', 'merge', '1', '--head', '--no-checks'], '--head');
});
