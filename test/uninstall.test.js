import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { listSnapshots } from '../src/backup.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-un-'));
  const data = path.join(root, 'data');
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: data };
  const out = [];
  const run = (args) => main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), ask: async () => { throw new Error('no prompt'); } });
  const mk = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  return { root, data, out, run, mk, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('install then uninstall round-trips the file byte for byte, and restore --latest undoes the uninstall', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n\nsome text\n');
    await s.run(['install', '--file', f, ...vals]);
    const withBlock = fs.readFileSync(f, 'utf8');
    s.out.length = 0;
    assert.equal(await s.run(['uninstall']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n\nsome text\n');
    assert.ok(s.out.some((l) => l.startsWith('removed:') && l.includes(path.resolve(f))));
    assert.equal(await s.run(['restore', '--latest']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), withBlock);
  } finally { s.rm(); }
});

test('content around the block, CRLF endings and other tools\' blocks are untouched', async () => {
  const s = sandbox();
  try {
    const other = '<!-- gentle-ai:persona -->\r\nkeep me\r\n<!-- /gentle-ai:persona -->\r\n';
    const f = s.mk('R.md', `# top\r\n\r\n${other}\r\n# bottom\r\n`);
    await s.run(['install', '--file', f, ...vals]);
    assert.ok(fs.readFileSync(f, 'utf8').includes('fudou-ryouho-workflow:sync-bare'));
    await s.run(['uninstall']);
    const after = fs.readFileSync(f, 'utf8');
    assert.ok(!after.includes('fudou-ryouho-workflow'));
    assert.ok(after.includes(other));
    assert.ok(after.startsWith('# top\r\n') && after.includes('# bottom\r\n'));
    assert.equal(after.split('\n').length - 1, after.split('\r\n').length - 1, 'still all CRLF');
  } finally { s.rm(); }
});

test('no block is unchanged, a missing file is absent, and neither writes a snapshot', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    const missing = path.join(s.root, 'gone.md');
    await s.run(['install', '--file', f, '--file', missing, ...vals]);
    fs.rmSync(missing);
    fs.writeFileSync(f, '# no block here\n');
    const before = listSnapshots(s.data).length;
    s.out.length = 0;
    assert.equal(await s.run(['uninstall']), 0);
    assert.ok(s.out.some((l) => l.startsWith('unchanged:')));
    assert.ok(s.out.some((l) => l.startsWith('absent:')));
    assert.equal(listSnapshots(s.data).length, before);
    assert.ok(!fs.existsSync(missing), 'never creates files');
  } finally { s.rm(); }
});

test('--dry-run reports and writes nothing', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const before = fs.readFileSync(f, 'utf8');
    const snaps = listSnapshots(s.data).length;
    s.out.length = 0;
    assert.equal(await s.run(['uninstall', '--dry-run']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), before);
    assert.equal(listSnapshots(s.data).length, snaps);
    assert.ok(s.out.some((l) => /would be removed/.test(l)));
  } finally { s.rm(); }
});

test('several targets are removed together in one snapshot', async () => {
  const s = sandbox();
  try {
    const a = s.mk('a/R.md', '# a\n');
    const b = s.mk('b/R.md', '# b\n');
    await s.run(['install', '--file', a, '--file', b, ...vals]);
    const before = listSnapshots(s.data).length;
    assert.equal(await s.run(['uninstall']), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), '# a\n');
    assert.equal(fs.readFileSync(b, 'utf8'), '# b\n');
    const snaps = listSnapshots(s.data);
    assert.equal(snaps.length, before + 1);
    assert.equal(snaps[0].manifest.files.length, 2);
  } finally { s.rm(); }
});

test('malformed markers in one target refuse the whole run before any write', async () => {
  const s = sandbox();
  try {
    const good = s.mk('good/R.md', '# g\n');
    const bad = s.mk('bad/R.md', '# b\n');
    await s.run(['install', '--file', good, '--file', bad, ...vals]);
    fs.appendFileSync(bad, '\n<!-- fudou-ryouho-workflow:sync-bare -->\norphan\n');
    const goodBefore = fs.readFileSync(good, 'utf8');
    const badBefore = fs.readFileSync(bad, 'utf8');
    const snaps = listSnapshots(s.data).length;
    s.out.length = 0;
    assert.equal(await s.run(['uninstall']), 1);
    assert.ok(s.out.some((l) => /Duplicate|Orphan/i.test(l)));
    assert.equal(fs.readFileSync(good, 'utf8'), goodBefore);
    assert.equal(fs.readFileSync(bad, 'utf8'), badBefore);
    assert.equal(listSnapshots(s.data).length, snaps);
  } finally { s.rm(); }
});

test('the config stays after uninstall and sync installs the block again', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    await s.run(['uninstall']);
    assert.ok(fs.existsSync(path.join(s.data, 'config.json')));
    await s.run(['sync']);
    assert.ok(fs.readFileSync(f, 'utf8').includes('fudou-ryouho-workflow:sync-bare'));
  } finally { s.rm(); }
});

test('--file and --target act only on those targets and need no config', async () => {
  const s = sandbox();
  try {
    const a = s.mk('a/R.md', '# a\n');
    const b = s.mk('b/R.md', '# b\n');
    await s.run(['install', '--file', a, '--file', b, ...vals]);
    const bWith = fs.readFileSync(b, 'utf8');
    fs.rmSync(path.join(s.data, 'config.json'));
    assert.equal(await s.run(['uninstall']), 1);
    assert.ok(s.out.some((l) => /install/.test(l)));
    assert.equal(await s.run(['uninstall', '--file', a]), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), '# a\n');
    assert.equal(fs.readFileSync(b, 'utf8'), bWith);
    const claude = s.mk('.claude/CLAUDE.md', '# c\n');
    await s.run(['install', '--target', 'claude', ...vals]);
    assert.ok(fs.readFileSync(claude, 'utf8').includes('fudou-ryouho-workflow'));
    assert.equal(await s.run(['uninstall', '--target', 'claude']), 0);
    assert.equal(fs.readFileSync(claude, 'utf8'), '# c\n');
  } finally { s.rm(); }
});

test('--purge deletes only config.json and backups, then the directory if empty', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    s.out.length = 0;
    assert.equal(await s.run(['uninstall', '--purge', '--dry-run']), 0);
    assert.ok(fs.existsSync(path.join(s.data, 'config.json')));
    assert.ok(s.out.some((l) => /would delete/.test(l)));
    s.out.length = 0;
    assert.equal(await s.run(['uninstall', '--purge']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n');
    assert.ok(!fs.existsSync(s.data), 'empty data dir removed');
    assert.ok(s.out.some((l) => /backups.*gone|cannot be undone/i.test(l)));
  } finally { s.rm(); }
});

test('--purge never deletes unknown files in the data directory', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const stray = path.join(s.data, 'precious.txt');
    fs.writeFileSync(stray, 'do not delete');
    assert.equal(await s.run(['uninstall', '--purge']), 0);
    assert.equal(fs.readFileSync(stray, 'utf8'), 'do not delete');
    assert.ok(!fs.existsSync(path.join(s.data, 'config.json')));
    assert.ok(!fs.existsSync(path.join(s.data, 'backups')));
  } finally { s.rm(); }
});

test('uninstall rejects unknown options', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['uninstall', '--bogus']), 1);
  } finally { s.rm(); }
});
