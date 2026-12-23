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

const skillFiles = ['SKILL.md', 'audit.md', 'cleanup.md', 'setup.md', 'stacked.md', 'unison.md'];

test('sync installs the skill for the claude target only, and uninstall removes it', async () => {
  const s = sandbox();
  try {
    const dir = path.join(s.root, '.claude', 'skills', 'skill-workflow');
    assert.equal(await s.run(['install', '--file', path.join(s.root, 'RULES.md'), ...vals]), 0);
    assert.equal(fs.existsSync(dir), false);

    assert.equal(await s.run(['target', 'add', 'claude']), 0);
    assert.equal(await s.run(['sync', '--dry-run']), 0);
    assert.equal(fs.existsSync(dir), false);
    assert.equal(await s.run(['sync']), 0);
    assert.deepEqual(fs.readdirSync(dir).sort(), skillFiles);
    const skill = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    assert.match(skill, /^---\nname: skill-workflow\n/);
    assert.match(skill, /disable-model-invocation: true/);
    const all = skillFiles.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
    assert.doesNotMatch(all, /\{\{/);
    assert.match(all, /u@h/);
    for (const link of skill.matchAll(/\]\(([\w-]+\.md)\)/g)) assert.ok(skillFiles.includes(link[1]), link[1]);

    const before = s.out.length;
    assert.equal(await s.run(['sync']), 0);
    assert.ok(s.out.slice(before).every(line => !/^(created|updated)/.test(line)), s.out.slice(before).join());

    fs.writeFileSync(path.join(dir, 'notes.md'), 'mine');
    assert.equal(await s.run(['uninstall']), 0);
    assert.deepEqual(fs.readdirSync(dir), ['notes.md']);
  } finally { s.rm(); }
});

test('a skill-workflow the CLI did not write is left alone', async () => {
  const s = sandbox();
  try {
    const file = path.join(s.root, '.claude', 'skills', 'skill-workflow', 'SKILL.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'my own skill');
    assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0);
    assert.equal(await s.run(['uninstall']), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), 'my own skill');
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['SKILL.md']);
    assert.ok(s.out.some(line => /^skipped: .*skill-workflow/.test(line)), s.out.join('\n'));
  } finally { s.rm(); }
});

test('files of the same name without our SKILL.md are left alone, and uninstall says so', async () => {
  const s = sandbox();
  try {
    const file = path.join(s.root, '.claude', 'skills', 'skill-workflow', 'audit.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'my checklist');
    assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0);
    const before = s.out.length;
    assert.equal(await s.run(['uninstall']), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), 'my checklist');
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['audit.md']);
    assert.ok(s.out.slice(before).some(line => /^skipped: .*skill-workflow/.test(line)), s.out.join('\n'));
  } finally { s.rm(); }
});

test('uninstall keeps a linked skill directory the user made', async () => {
  const s = sandbox();
  try {
    const dir = path.join(s.root, '.claude', 'skills', 'skill-workflow');
    const elsewhere = path.join(s.root, 'elsewhere');
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, dir, 'junction');
    assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0);
    assert.equal(await s.run(['uninstall']), 0);
    assert.ok(fs.lstatSync(dir).isSymbolicLink());
  } finally { s.rm(); }
});

test('claude gets the short block only where the skill is installed', async () => {
  const s = sandbox();
  try {
    const claude = path.join(s.root, '.claude', 'CLAUDE.md');
    const other = path.join(s.root, 'AGENTS.md');
    assert.equal(await s.run(['install', '--target', 'claude', '--file', other, ...vals]), 0);
    const short = fs.readFileSync(claude, 'utf8');
    assert.match(short, /\/skill-workflow <task and scope>/);
    assert.doesNotMatch(short, /u@h|push remoto/);
    assert.match(fs.readFileSync(other, 'utf8'), /push remoto/);
  } finally { s.rm(); }

  const t = sandbox();
  try {
    const own = path.join(t.root, '.claude', 'skills', 'skill-workflow', 'SKILL.md');
    fs.mkdirSync(path.dirname(own), { recursive: true });
    fs.writeFileSync(own, 'my own skill');
    assert.equal(await t.run(['install', '--target', 'claude', ...vals]), 0);
    assert.match(fs.readFileSync(path.join(t.root, '.claude', 'CLAUDE.md'), 'utf8'), /push remoto/);
  } finally { t.rm(); }
});
