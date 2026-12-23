import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox(t, configDir) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-ccd-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const claude = path.join(root, configDir ?? '.claude');
  const out = [];
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: path.join(root, 'data'), CLAUDE_CONFIG_DIR: configDir === undefined ? '' : claude };
  const run = async (args, io = {}) => {
    out.length = 0;
    return main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), interactive: false, ...io });
  };
  return { root, claude, out, run, rules: path.join(claude, 'CLAUDE.md'), skill: path.join(claude, 'skills', 'skill-workflow') };
}

test('install, sync and uninstall follow CLAUDE_CONFIG_DIR and leave ~/.claude alone', async (t) => {
  const s = sandbox(t, 'work-config');
  const usual = path.join(s.root, '.claude', 'CLAUDE.md');
  for (const file of [usual, s.rules]) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '# Mine\n'); }

  assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0, s.out.join('\n'));
  assert.match(fs.readFileSync(s.rules, 'utf8'), /^# Mine\n[\s\S]*skill-workflow/);
  assert.ok(fs.existsSync(path.join(s.skill, 'SKILL.md')));
  assert.equal(await s.run(['sync']), 0);
  assert.ok(s.out.every((line) => !/^(created|updated)/.test(line)), s.out.join('\n'));

  assert.equal(await s.run(['uninstall']), 0, s.out.join('\n'));
  assert.equal(fs.readFileSync(s.rules, 'utf8'), '# Mine\n');
  assert.equal(fs.existsSync(s.skill), false);
  assert.equal(fs.readFileSync(usual, 'utf8'), '# Mine\n');
  assert.deepEqual(fs.readdirSync(path.join(s.root, '.claude')), ['CLAUDE.md']);
});

test('the target commands name the file in CLAUDE_CONFIG_DIR', async (t) => {
  const s = sandbox(t, 'work-config');
  await s.run(['install', '--target', 'claude', ...vals]);
  await s.run(['target', 'list']);
  assert.deepEqual(s.out, [`claude  ${s.rules}`]);
  await s.run(['target', 'add', '--file', s.rules]);
  assert.deepEqual(s.out, [`Target already configured: ${s.rules}`]);
  assert.equal(await s.run(['target', 'remove', '--file', s.rules]), 0);
  await s.run(['target', 'list']);
  assert.deepEqual(s.out, ['No targets configured.']);
});

test('an empty CLAUDE_CONFIG_DIR means ~/.claude', async (t) => {
  const s = sandbox(t);
  assert.equal(await s.run(['install', '--target', 'claude', ...vals]), 0, s.out.join('\n'));
  assert.ok(fs.existsSync(s.rules));
  assert.ok(fs.existsSync(path.join(s.skill, 'SKILL.md')));
});

test('the menu shows and removes the target in CLAUDE_CONFIG_DIR', async (t) => {
  const s = sandbox(t, 'work-config');
  await s.run(['install', '--target', 'claude', ...vals]);
  const answers = ['config', 'targets', 'add', null, 'config', 'targets', 'remove', s.rules, 'exit'];
  const seen = [];
  const ui = {
    intro() {}, outro() {}, show() {}, text: async () => null, confirm: async () => false,
    select: async ({ options }) => { seen.push(options); return answers.shift() ?? null; },
  };
  assert.equal(await s.run([], { ui, interactive: true }), 0);
  assert.equal(seen.flat().find((option) => option.label === 'Claude Code').hint, s.rules);
  assert.ok(seen.flat().some((option) => option.value === s.rules));
  await s.run(['target', 'list']);
  assert.deepEqual(s.out, ['No targets configured.']);
});
