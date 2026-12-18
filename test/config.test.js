import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-cf-'));
  const data = path.join(root, 'data');
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: data };
  const out = [];
  const run = (args) => main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), ask: async () => { throw new Error('no prompt'); } });
  const cfgPath = path.join(data, 'config.json');
  const read = () => JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  return { root, data, out, run, read, cfgPath, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('install saves config version 1, resolves --file to an absolute path and keeps backupKeep on reinstall', async () => {
  const s = sandbox();
  const cwd = process.cwd();
  try {
    process.chdir(s.root);
    await s.run(['install', '--file', 'rel.md', ...vals]);
    process.chdir(cwd);
    const c = s.read();
    assert.equal(c.version, 1);
    assert.equal(c.targets[0].file, path.join(s.root, 'rel.md'));
    c.backupKeep = 4;
    fs.writeFileSync(s.cfgPath, JSON.stringify(c));
    await s.run(['install', '--target', 'claude', '--host', 'z@h']);
    const again = s.read();
    assert.equal(again.backupKeep, 4);
    assert.equal(again.values.host, 'z@h');
  } finally { process.chdir(cwd); s.rm(); }
});

test('config path, show and get', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['config', 'path']), 0);
    assert.equal(s.out.at(-1), s.cfgPath);
    assert.equal(await s.run(['config', 'show']), 1);
    assert.ok(s.out.some((l) => /install/.test(l)));
    await s.run(['install', '--target', 'claude', ...vals]);
    s.out.length = 0;
    assert.equal(await s.run(['config', 'show']), 0);
    const shown = JSON.parse(s.out.join('\n'));
    assert.equal(shown.version, 1);
    assert.equal(shown.values.host, 'u@h');
    s.out.length = 0;
    assert.equal(await s.run(['config', 'get', 'host']), 0);
    assert.deepEqual(s.out, ['u@h']);
    s.out.length = 0;
    await s.run(['config', 'get', 'backupKeep']);
    assert.deepEqual(s.out, ['10']);
    s.out.length = 0;
    assert.equal(await s.run(['config', 'get', 'nope']), 1);
    assert.ok(s.out.some((l) => /host.*ghUser.*unisonRemote.*hubHome.*backupKeep/.test(l)));
  } finally { s.rm(); }
});

test('config set persists valid values and the next sync uses them', async () => {
  const s = sandbox();
  try {
    const f = path.join(s.root, 'R.md');
    await s.run(['install', '--file', f, ...vals]);
    assert.equal(await s.run(['config', 'set', 'host', 'n@h']), 0);
    assert.equal(s.read().values.host, 'n@h');
    assert.equal(await s.run(['config', 'set', 'backupKeep', '3']), 0);
    assert.strictEqual(s.read().backupKeep, 3);
    await s.run(['sync']);
    assert.ok(fs.readFileSync(f, 'utf8').includes('`n@h`'));
  } finally { s.rm(); }
});

test('config set rejects invalid input without writing anything', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    const before = fs.readFileSync(s.cfgPath, 'utf8');
    for (const args of [
      ['hubHome', 'C:/Program Files/Git/home/hub'],
      ['unisonRemote', 'relative/path'],
      ['backupKeep', '0'], ['backupKeep', '1.5'], ['backupKeep', 'abc'],
      ['host', '   '], ['nope', 'x'],
    ]) {
      s.out.length = 0;
      assert.equal(await s.run(['config', 'set', ...args]), 1, args.join(' '));
      assert.ok(s.out.length > 0);
    }
    assert.equal(await s.run(['config', 'set', 'host']), 1);
    assert.ok(s.out.some((l) => /Usage/.test(l)));
    assert.equal(fs.readFileSync(s.cfgPath, 'utf8'), before);
  } finally { s.rm(); }
});

test('config set without a config asks for install', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['config', 'set', 'host', 'x']), 1);
    assert.ok(s.out.some((l) => /install/.test(l)));
  } finally { s.rm(); }
});

test('target list, add and remove; duplicates are detected by resolved path', async () => {
  const s = sandbox();
  const cwd = process.cwd();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    s.out.length = 0;
    assert.equal(await s.run(['target', 'list']), 0);
    assert.ok(s.out.some((l) => l.includes(path.join(s.root, '.claude', 'CLAUDE.md'))));
    const extra = path.join(s.root, 'x', 'R.md');
    assert.equal(await s.run(['target', 'add', '--file', extra]), 0);
    assert.equal(s.read().targets.length, 2);
    s.out.length = 0;
    assert.equal(await s.run(['target', 'add', '--file', extra]), 0);
    assert.ok(s.out.some((l) => /already/.test(l)));
    assert.equal(await s.run(['target', 'add', '--file', path.join(s.root, '.claude', 'CLAUDE.md')]), 0);
    assert.equal(s.read().targets.length, 2, 'same path as the claude target is a duplicate');
    process.chdir(s.root);
    assert.equal(await s.run(['target', 'add', '--file', 'rel/R.md']), 0);
    process.chdir(cwd);
    assert.equal(s.read().targets.at(-1).file, path.join(s.root, 'rel', 'R.md'));
    s.out.length = 0;
    assert.equal(await s.run(['target', 'remove', '--file', extra]), 0);
    assert.equal(s.read().targets.length, 2);
    assert.ok(s.out.some((l) => /left in place/.test(l)));
    assert.equal(await s.run(['target', 'remove', 'claude']), 0);
    assert.equal(s.read().targets.length, 1);
    assert.equal(await s.run(['target', 'remove', 'claude']), 1);
    assert.equal(await s.run(['target', 'add', 'pi']), 1);
    assert.equal(await s.run(['target', 'wat']), 1);
  } finally { process.chdir(cwd); s.rm(); }
});

test('target add and remove never touch the target files', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    const f = path.join(s.root, 'untouched.md');
    fs.writeFileSync(f, '# keep\n');
    await s.run(['target', 'add', '--file', f]);
    await s.run(['target', 'remove', '--file', f]);
    assert.equal(fs.readFileSync(f, 'utf8'), '# keep\n');
  } finally { s.rm(); }
});

test('a corrupt, ill-shaped or newer config is a clear error naming the file', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    const good = s.read();
    const cases = [
      ['{not json', /not valid JSON/],
      [JSON.stringify({ ...good, targets: 'claude' }), /corrupt|invalid/i],
      [JSON.stringify({ ...good, targets: [{ nope: 1 }] }), /corrupt|invalid/i],
      [JSON.stringify({ ...good, values: null }), /corrupt|invalid/i],
      [JSON.stringify({ ...good, version: 99 }), /newer/],
    ];
    for (const [text, re] of cases) {
      fs.writeFileSync(s.cfgPath, text);
      for (const args of [['sync'], ['config', 'show'], ['target', 'list']]) {
        s.out.length = 0;
        assert.equal(await s.run(args), 1, args.join(' '));
        assert.ok(s.out.some((l) => re.test(l) && l.includes(s.cfgPath)), `${text.slice(0, 20)} -> ${s.out.join('|')}`);
      }
    }
  } finally { s.rm(); }
});

test('a legacy config without version still works and gains version 1 when saved', async () => {
  const s = sandbox();
  try {
    await s.run(['install', '--target', 'claude', ...vals]);
    const legacy = s.read();
    delete legacy.version;
    fs.writeFileSync(s.cfgPath, JSON.stringify(legacy));
    assert.equal(await s.run(['sync']), 0);
    assert.equal(await s.run(['config', 'set', 'host', 'n@h']), 0);
    assert.equal(s.read().version, 1);
  } finally { s.rm(); }
});

test('config with an unknown subcommand prints usage', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['config', 'wat']), 1);
    assert.ok(s.out.some((l) => /Usage/.test(l)));
  } finally { s.rm(); }
});
