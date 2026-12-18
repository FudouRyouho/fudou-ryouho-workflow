import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { main } from '../src/cli.js';
import { listSnapshots } from '../src/backup.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-bk-'));
  const data = path.join(root, 'data');
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: data };
  const out = [];
  const run = (args) => main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), ask: async () => { throw new Error('no prompt'); } });
  const cfgPath = path.join(data, 'config.json');
  const edit = (fn) => { const c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); fn(c); fs.writeFileSync(cfgPath, JSON.stringify(c)); };
  return { root, data, out, run, edit, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const mk = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

test('one snapshot per run, with a manifest of original path, sha256, size and CLI version', async () => {
  const s = sandbox();
  try {
    const a = mk(s.root, 'a/.claude/CLAUDE.md', '# a\n');
    const b = mk(s.root, 'b/.claude/CLAUDE.md', '# b\n');
    await s.run(['install', '--file', a, '--file', b, ...vals]);
    const snaps = listSnapshots(s.data);
    assert.equal(snaps.length, 1);
    const { id, manifest } = snaps[0];
    assert.equal(manifest.version, 1);
    assert.match(manifest.cliVersion, /^\d+\.\d+\.\d+/);
    assert.equal(manifest.files.length, 2);
    const byOriginal = Object.fromEntries(manifest.files.map((f) => [f.original, f]));
    for (const [file, text] of [[a, '# a\n'], [b, '# b\n']]) {
      const e = byOriginal[path.resolve(file)];
      assert.ok(e, `entry for ${file}`);
      assert.equal(e.sha256, sha(text));
      assert.equal(e.size, Buffer.byteLength(text));
      assert.equal(fs.readFileSync(path.join(s.data, 'backups', id, e.backup), 'utf8'), text);
    }
    assert.notEqual(manifest.files[0].backup, manifest.files[1].backup);
  } finally { s.rm(); }
});

test('no snapshot when nothing changes, when the file is new, or on --dry-run', async () => {
  const s = sandbox();
  try {
    const a = path.join(s.root, 'new', 'RULES.md');
    await s.run(['install', '--file', a, ...vals]);
    assert.equal(listSnapshots(s.data).length, 0);
    await s.run(['sync']);
    assert.equal(listSnapshots(s.data).length, 0);
    s.edit((c) => { c.values.host = 'n@h'; });
    await s.run(['sync', '--dry-run']);
    assert.equal(listSnapshots(s.data).length, 0);
    await s.run(['sync']);
    assert.equal(listSnapshots(s.data).length, 1);
  } finally { s.rm(); }
});

test('retention keeps the newest backupKeep snapshots and ignores directories without a manifest', async () => {
  const s = sandbox();
  try {
    const a = mk(s.root, 'RULES.md', '# a\n');
    await s.run(['install', '--file', a, ...vals]);
    const legacy = path.join(s.data, 'backups', '2020-01-01T00-00-00-000Z');
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, 'old.bak'), 'x');
    s.edit((c) => { c.backupKeep = 2; });
    const hosts = ['h1', 'h2', 'h3', 'h4'];
    for (const h of hosts) { s.edit((c) => { c.values.host = h; }); await s.run(['sync']); }
    const snaps = listSnapshots(s.data);
    assert.equal(snaps.length, 2);
    const kept = snaps.map((x) => fs.readFileSync(path.join(s.data, 'backups', x.id, x.manifest.files[0].backup), 'utf8'));
    assert.ok(kept.some((t) => t.includes('`h3`')) && kept.some((t) => t.includes('`h2`')), 'the two newest backups hold the two previous hosts');
    assert.ok(fs.existsSync(legacy), 'manifest-less directory untouched');
  } finally { s.rm(); }
});

test('default retention is 10 and an invalid backupKeep is an error', async () => {
  const s = sandbox();
  try {
    const a = mk(s.root, 'RULES.md', '# a\n');
    await s.run(['install', '--file', a, ...vals]);
    for (let i = 0; i < 12; i++) { s.edit((c) => { c.values.host = `h${i}`; }); await s.run(['sync']); }
    assert.equal(listSnapshots(s.data).length, 10);
    s.edit((c) => { c.backupKeep = 0; });
    s.edit((c) => { c.values.host = 'zz'; });
    assert.equal(await s.run(['sync']), 1);
    assert.ok(s.out.some((l) => /backupKeep/.test(l)));
  } finally { s.rm(); }
});

test('snapshots created in the same millisecond get distinct ids', async () => {
  const s = sandbox();
  try {
    const { createSnapshot } = await import('../src/backup.js');
    const f = mk(s.root, 'x.md', 'x');
    const now = new Date('2026-01-01T00:00:00.000Z');
    const one = createSnapshot({ dir: s.data, files: [f], cliVersion: '0.0.0', now });
    const two = createSnapshot({ dir: s.data, files: [f], cliVersion: '0.0.0', now });
    assert.notEqual(one.id, two.id);
    assert.deepEqual(listSnapshots(s.data).map((x) => x.id), [two.id, one.id]);
  } finally { s.rm(); }
});

test('if the snapshot cannot be written no target is modified', async () => {
  const s = sandbox();
  try {
    const a = mk(s.root, 'RULES.md', '# a\n');
    await s.run(['install', '--file', a, ...vals]);
    s.edit((c) => { c.values.host = 'n@h'; });
    fs.rmSync(path.join(s.data, 'backups'), { recursive: true, force: true });
    fs.writeFileSync(path.join(s.data, 'backups'), 'i am a file, not a directory');
    const before = fs.readFileSync(a, 'utf8');
    assert.equal(await s.run(['sync']), 1);
    assert.equal(fs.readFileSync(a, 'utf8'), before);
  } finally { s.rm(); }
});
