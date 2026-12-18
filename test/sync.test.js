import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-'));
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: path.join(root, 'data'), PI_CODING_AGENT_DIR: path.join(root, 'pi'), HOME: root, USERPROFILE: root };
  const out = [];
  const run = (args) => main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), ask: async () => { throw new Error('no prompt expected'); } });
  return { root, env, out, run, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

test('install with --file writes the block, config and runs sync', async () => {
  const s = sandbox();
  try {
    const f = path.join(s.root, 'RULES.md');
    fs.writeFileSync(f, '# mine\n');
    assert.equal(await s.run(['install', '--file', f, ...vals]), 0);
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(text.startsWith('# mine\n'));
    assert.ok(text.includes('<!-- fudou-ryouho-workflow:sync-bare -->'));
    assert.ok(text.includes('`<host>`: `u@h`'));
    const cfg = JSON.parse(fs.readFileSync(path.join(s.env.FUDOU_RYOUHO_WORKFLOW_HOME, 'config.json'), 'utf8'));
    assert.deepEqual(cfg.values, { host: 'u@h', ghUser: 'gh', unisonRemote: '/x/unison', hubHome: '/home/hubuser' });
  } finally { s.rm(); }
});

test('built-in target claude resolves; pi is not supported in 0.1', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0);
    assert.ok(fs.existsSync(path.join(s.root, '.claude', 'CLAUDE.md')));
    assert.equal(await s.run(['install', '--target', 'pi', ...vals]), 1);
    assert.ok(s.out.some((l) => /Unknown target/.test(l)));
  } finally { s.rm(); }
});

test('sync is idempotent, backs up before a write and keeps outside content', async () => {
  const s = sandbox();
  try {
    const f = path.join(s.root, 'RULES.md');
    fs.writeFileSync(f, '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const first = fs.readFileSync(f, 'utf8');
    const cfgPath = path.join(s.env.FUDOU_RYOUHO_WORKFLOW_HOME, 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.values.host = 'new@h';
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    assert.equal(await s.run(['sync']), 0);
    const second = fs.readFileSync(f, 'utf8');
    assert.ok(second.startsWith('# mine\n'));
    assert.ok(second.includes('`new@h`') && !second.includes('`u@h`'));
    const backups = fs.readdirSync(path.join(s.env.FUDOU_RYOUHO_WORKFLOW_HOME, 'backups'), { recursive: true });
    assert.ok(backups.length > 0);
    assert.equal(await s.run(['sync']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), second);
    assert.notEqual(first, second);
  } finally { s.rm(); }
});

test('sync --dry-run writes nothing', async () => {
  const s = sandbox();
  try {
    const f = path.join(s.root, 'RULES.md');
    fs.writeFileSync(f, '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    fs.writeFileSync(f, '# mine\n');
    assert.equal(await s.run(['sync', '--dry-run']), 0);
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n');
    assert.ok(s.out.some((l) => /would/i.test(l)));
  } finally { s.rm(); }
});

test('sync without config fails with a clear message', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['sync']), 1);
    assert.ok(s.out.some((l) => /install/.test(l)));
  } finally { s.rm(); }
});

test('unknown command exits 1 and prints help', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['nope']), 1);
    assert.ok(s.out.some((l) => /Usage/.test(l)));
  } finally { s.rm(); }
});

test('install rejects hub paths that are not POSIX-absolute (Git Bash path mangling)', async () => {
  const s = sandbox();
  try {
    const bad = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', 'C:/Program Files/Git/home/hub'];
    assert.equal(await s.run(['install', '--target', 'claude', ...bad]), 1);
    assert.ok(s.out.some((l) => /MSYS_NO_PATHCONV/.test(l) && /hubHome/.test(l)));
    assert.ok(!fs.existsSync(path.join(s.env.FUDOU_RYOUHO_WORKFLOW_HOME, 'config.json')));
  } finally { s.rm(); }
});
