import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox } from './support/design-fixture.js';

// Drives the real menu: each prompt takes the next answer, null is Esc.
function setup(t) {
  const s = sandbox();
  t.after(s.rm);
  const menu = async (answers, io = {}) => {
    const queue = [...answers];
    const prompts = [];
    const shown = [];
    const next = async (options) => {
      prompts.push(options);
      assert.ok(queue.length, 'unexpected prompt: ' + options.message);
      return queue.shift();
    };
    const ui = { intro() {}, outro() {}, select: next, confirm: next, text: next, show: (title, text, isError) => shown.push({ title, text, isError }) };
    assert.equal(await s.run([], { interactive: true, ui, fetchLatest: async () => 'v1.0.0', ...io }), 0);
    assert.equal(queue.length, 0, 'unused answers: ' + queue.join());
    const confirms = prompts.filter((prompt) => 'initialValue' in prompt);
    assert.ok(confirms.every((prompt) => prompt.initialValue === false), 'every question defaults to No');
    return { prompts, shown, confirms, text: shown.map((row) => row.text).join('\n') };
  };
  return { ...s, menu, skill: path.join(s.root, '.claude', 'skills', 'gentle-design', 'SKILL.md'), settings: path.join(s.root, '.claude.json') };
}

test('the Design menu lists its actions, and Esc or No writes nothing', async (t) => {
  const s = setup(t);
  const { prompts } = await s.menu(['design', null, 'design', 'build', false, 'design', 'build', null, 'exit']);
  assert.ok(prompts[0].options.some((option) => option.value === 'design' && option.label === 'Design'));
  assert.deepEqual(prompts[1].options.map((option) => option.value), ['build', 'install', 'check', 'uninstall']);
  assert.match(prompts.find((prompt) => /download/i.test(prompt.message)).message, /gentle-shell/);
  assert.equal(fs.existsSync(s.data), false);
  assert.equal(fs.existsSync(s.settings), false);
});

test('install from the menu says what is missing before a build', async (t) => {
  const s = setup(t);
  const { shown, confirms } = await s.menu(['design', 'install', 'exit']);
  assert.equal(shown[0].isError, true);
  assert.match(shown[0].text, /design build/);
  assert.equal(confirms.length, 0);
});

test('build, install, check and uninstall from the menu', async (t) => {
  const s = setup(t);
  const built = await s.menu(['design', 'build', true, 'design', 'check', 'exit']);
  assert.match(built.text, /Built the design engine from v1\.0\.0/);
  assert.match(built.text, /latest gentle-shell release/);
  assert.equal(fs.existsSync(s.skill), false);

  const refused = await s.menu(['design', 'install', false, 'exit']);
  assert.match(refused.text, /would be created: .*gentle-design/);
  assert.equal(fs.existsSync(s.skill), false);
  assert.equal(fs.existsSync(s.settings), false);
  const installed = await s.menu(['design', 'install', true, 'exit']);
  assert.match(installed.text, /Restart Claude Code/);
  assert.ok(fs.existsSync(s.skill));
  assert.ok(JSON.parse(fs.readFileSync(s.settings, 'utf8')).mcpServers.design);

  const again = await s.menu(['design', 'install', 'exit']);
  assert.equal(again.confirms.length, 0, 'nothing to change, nothing to ask');

  const kept = await s.menu(['design', 'uninstall', false, 'exit']);
  assert.match(kept.text, /would be removed/);
  assert.ok(fs.existsSync(s.skill));
  await s.menu(['design', 'uninstall', true, 'exit']);
  assert.equal(fs.existsSync(s.skill), false);
  assert.equal(JSON.parse(fs.readFileSync(s.settings, 'utf8')).mcpServers.design, undefined);
  assert.ok(fs.existsSync(s.built()), 'the engine stays');
  const nothing = await s.menu(['design', 'uninstall', 'exit']);
  assert.match(nothing.text, /Nothing to remove/);
  assert.equal(nothing.confirms.length, 0);
});

test('the purge question of Uninstall names everything it deletes', async (t) => {
  const s = setup(t);
  const rules = path.join(s.root, 'rules.md');
  assert.equal(await s.run(['install', '--file', rules, '--host', 'u@h', '--gh-user', 'g', '--unison-remote', '/x/unison', '--hub-home', '/home/h']), 0, s.text());
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const { confirms } = await s.menu(['uninstall', true, true, 'exit']);
  assert.match(confirms[1].message, /config.*backups.*design engine.*cannot be undone/i);
  assert.equal(fs.existsSync(s.data), false);
});
