import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox } from './support/design-fixture.js';
import { failOn } from './support/fail-on.js';

const bin = path.join(import.meta.dirname, '..', 'bin', 'fudou-ryouho-workflow.js');
const NAMES = ['gentle-design/SKILL.md', 'gentle-ui-design/SKILL.md', 'gentle-ui-design/references/motion.md'];

// One real build serves every test; each one starts from a fresh copy of it.
let shared;
test.after(() => shared?.rm());

async function ready() {
  if (!shared) {
    shared = sandbox();
    assert.equal(await shared.run(['design', 'build']), 0, shared.text());
    fs.cpSync(shared.data, path.join(shared.root, 'built'), { recursive: true });
  }
  const s = { ...shared };
  for (const name of ['data', '.claude', '.claude.json']) fs.rmSync(path.join(s.root, name), { recursive: true, force: true });
  fs.cpSync(path.join(s.root, 'built'), s.data, { recursive: true });
  s.out.length = 0;
  const skills = path.join(s.root, '.claude', 'skills');
  const settings = path.join(s.root, '.claude.json');
  Object.assign(s, {
    skills, settings,
    skill: (name) => path.join(skills, name),
    read: (file) => fs.readFileSync(file, 'utf8'),
    config: () => JSON.parse(fs.readFileSync(settings, 'utf8')),
    write(file, content) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); },
    backups: () => { try { return fs.readdirSync(path.join(s.data, 'backups')); } catch { return []; } },
  });
  return s;
}

test('design build renders both skills, patched, and no other', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  const designPatches = [{ id: 'words', file: 'skills/design/SKILL.md', find: 'the terminal', replace: 'the chat', reason: 'test' }];
  assert.equal(await s.run(['design', 'build'], { designPatches }), 0, s.text());
  assert.match(fs.readFileSync(s.built('skills', 'gentle-design', 'SKILL.md'), 'utf8'), /Design from the chat\./);
  assert.equal(fs.readFileSync(s.built('skills', 'gentle-ui-design', 'references', 'motion.md'), 'utf8'), '# Motion\n');
  assert.deepEqual(fs.readdirSync(s.built('skills')).sort(), ['gentle-design', 'gentle-ui-design']);
});

test('design build fails when the release has no design skill', async (t) => {
  const s = sandbox({ 'skills/design/SKILL.md': null });
  t.after(s.rm);
  assert.equal(await s.run(['design', 'build']), 1);
  assert.match(s.text(), /skills\/design\/SKILL\.md/);
  assert.equal(fs.existsSync(s.built()), false);
});

test('design install writes the skills and registers the server', async () => {
  const s = await ready();
  s.write(s.settings, JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } }, null, 2));
  assert.equal(await s.run(['design', 'install']), 0, s.text());
  for (const name of NAMES) assert.ok(s.read(s.skill(name)).startsWith(s.read(s.built('skills', name)).trimEnd()), name);
  assert.deepEqual(s.config(), {
    theme: 'dark',
    mcpServers: {
      other: { command: 'x' },
      design: { type: 'stdio', command: process.execPath, args: [bin, 'design', 'mcp'], env: { FUDOU_RYOUHO_WORKFLOW_HOME: s.data } },
    },
  });
  assert.equal(s.backups().length, 1, 'the settings are backed up');
  assert.match(s.text(), /\/gentle-design/);
});

test('design install changes nothing the second time', async () => {
  const s = await ready();
  await s.run(['design', 'install']);
  const before = s.read(s.settings);
  s.out.length = 0;
  assert.equal(await s.run(['design', 'install']), 0);
  assert.equal((s.text().match(/^unchanged: /gm) ?? []).length, 4, s.text());
  assert.equal(s.read(s.settings), before);
  assert.equal(s.backups().length, 0, 'new files need no backup');
});

test('design install --dry-run writes nothing', async () => {
  const s = await ready();
  assert.equal(await s.run(['design', 'install', '--dry-run']), 0);
  assert.equal((s.text().match(/^would be created: /gm) ?? []).length, 4, s.text());
  assert.equal(fs.existsSync(s.skills), false);
  assert.equal(fs.existsSync(s.settings), false);
});

test('design install takes over a server registered by hand and keeps its variables', async () => {
  const s = await ready();
  s.write(s.settings, JSON.stringify({ mcpServers: { design: { type: 'stdio', command: 'node', args: ['Z:/old/bin/fudou-ryouho-workflow.js', 'design', 'mcp'], env: { GENTLE_DESIGN_OPEN_BROWSER: '0' } } } }));
  assert.equal(await s.run(['design', 'install']), 0);
  const { design } = s.config().mcpServers;
  assert.deepEqual(design.args, [bin, 'design', 'mcp']);
  assert.equal(design.env.GENTLE_DESIGN_OPEN_BROWSER, '0');
});

test('design install never touches files or a server that are not its own', async () => {
  const s = await ready();
  s.write(s.skill('gentle-design/SKILL.md'), 'mine\n');
  s.write(s.settings, JSON.stringify({ mcpServers: { design: { command: 'figma-mcp' } } }));
  assert.equal(await s.run(['design', 'install']), 0);
  assert.equal(s.read(s.skill('gentle-design/SKILL.md')), 'mine\n');
  assert.deepEqual(s.config().mcpServers.design, { command: 'figma-mcp' });
  assert.equal((s.text().match(/^skipped: /gm) ?? []).length, 2, s.text());
  assert.match(s.text(), /not made by this CLI/);
  assert.ok(fs.existsSync(s.skill('gentle-ui-design/SKILL.md')));
});

// Claude Code writes its settings whenever it wants: here, while the backup is made.
async function changedMeanwhile(s, args, file, content) {
  const real = fs.writeFileSync;
  fs.writeFileSync = (target, ...rest) => {
    real(target, ...rest);
    if (String(target).endsWith('.bak')) real(file, content);
  };
  try { return await s.run(args); } finally { fs.writeFileSync = real; }
}

test('design install and uninstall keep a change made to the settings meanwhile', async () => {
  const s = await ready();
  const theirs = '{"numStartups":2}\n';
  s.write(s.settings, '{"numStartups":1}\n');
  assert.equal(await changedMeanwhile(s, ['design', 'install'], s.settings, theirs), 1, s.text());
  assert.match(s.text(), /\.claude\.json changed meanwhile\. Nothing was changed/);
  assert.equal(s.read(s.settings), theirs);
  assert.equal(fs.existsSync(s.skills), false);

  assert.equal(await s.run(['design', 'install']), 0, s.text());
  const later = JSON.stringify({ ...s.config(), numStartups: 3 });
  assert.equal(await changedMeanwhile(s, ['design', 'uninstall'], s.settings, later), 1, s.text());
  assert.equal(s.read(s.settings), later);
  assert.ok(NAMES.every((name) => fs.existsSync(s.skill(name))));
});

test('design install keeps a change made to a skill meanwhile', async () => {
  const s = await ready();
  assert.equal(await s.run(['design', 'install']), 0, s.text());
  const file = s.skill(NAMES[0]);
  fs.appendFileSync(file, 'old\n');
  const settings = s.read(s.settings);
  assert.equal(await changedMeanwhile(s, ['design', 'install'], file, 'theirs'), 1, s.text());
  assert.equal(s.read(file), 'theirs');
  assert.equal(s.read(s.settings), settings);
});

test('design install refuses settings it cannot read, before writing anything', async () => {
  const s = await ready();
  s.write(s.settings, '{ broken');
  assert.equal(await s.run(['design', 'install']), 1);
  assert.match(s.text(), /\.claude\.json/);
  assert.equal(fs.existsSync(s.skills), false);
  assert.equal(s.read(s.settings), '{ broken');
});

test('design install removes a file the new release no longer has', async () => {
  const s = await ready();
  await s.run(['design', 'install']);
  const designPin = s.release('v2.0.0', { 'skills/gentle-ui-design/references/motion.md': null });
  await s.run(['design', 'build'], { designPin });
  s.write(s.skill('gentle-ui-design/notes.md'), 'mine\n');
  assert.equal(await s.run(['design', 'install']), 0);
  assert.equal(fs.existsSync(s.skill('gentle-ui-design/references')), false);
  assert.ok(fs.existsSync(s.skill('gentle-ui-design/notes.md')));
});

test('design install asks for a build when there is none', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  assert.equal(await s.run(['design', 'install']), 1);
  assert.match(s.text(), /design build/);
});

test('design uninstall undoes the install, without a build, and keeps the rest', async () => {
  const s = await ready();
  s.write(s.settings, JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } }));
  await s.run(['design', 'install']);
  s.write(s.skill('gentle-ui-design/notes.md'), 'mine\n');
  fs.rmSync(s.built(), { recursive: true });
  s.out.length = 0;
  assert.equal(await s.run(['design', 'uninstall', '--dry-run']), 0);
  assert.equal((s.text().match(/^would be removed: /gm) ?? []).length, 4, s.text());
  assert.ok(s.config().mcpServers.design);
  assert.equal(await s.run(['design', 'uninstall']), 0);
  assert.deepEqual(s.config(), { theme: 'dark', mcpServers: { other: { command: 'x' } } });
  assert.equal(fs.existsSync(s.skill('gentle-design')), false);
  assert.deepEqual(fs.readdirSync(s.skill('gentle-ui-design')), ['notes.md']);
});

test('design uninstall leaves files and a server that are not its own', async () => {
  const s = await ready();
  s.write(s.skill('gentle-design/SKILL.md'), 'mine\n');
  const settings = JSON.stringify({ mcpServers: { design: { command: 'figma-mcp' } } });
  s.write(s.settings, settings);
  assert.equal(await s.run(['design', 'uninstall']), 0);
  assert.equal(s.read(s.skill('gentle-design/SKILL.md')), 'mine\n');
  assert.equal(s.read(s.settings), settings);
});

test('uninstall --purge says when the design skills are still installed', async () => {
  const s = await ready();
  await s.run(['design', 'install']);
  s.out.length = 0;
  await s.run(['uninstall', '--purge', '--file', path.join(s.root, 'none.md')]);
  assert.match(s.text(), /design uninstall/);
});

test('design install and uninstall take only --dry-run', async (t) => {
  const s = sandbox();
  t.after(s.rm);
  assert.equal(await s.run(['design', 'install', '--force']), 1);
  assert.equal(await s.run(['design', 'build', '--dry-run']), 1);
  assert.match(s.text(), /Usage: fudou-ryouho-workflow design/);
});

for (const action of ['install', 'uninstall']) {
  test(`design ${action} stopped halfway says what changed`, async (t) => {
    const s = await ready();
    s.write(s.settings, JSON.stringify({ theme: 'dark' }));
    if (action === 'uninstall') assert.equal(await s.run(['design', 'install']), 0, s.text());
    s.out.length = 0;
    failOn(t, action === 'install' ? 'renameSync' : 'rmSync', 'motion.md');
    assert.equal(await s.run(['design', action]), 1, s.text());
    const kind = action === 'install' ? 'updated' : 'removed';
    assert.ok(s.text().includes(`  ${kind}: ${s.settings}`), s.text());
    assert.ok(s.text().includes(`  ${s.skill(NAMES[2])}`), s.text());
    assert.ok(s.text().includes(`Undo with: fudou-ryouho-workflow restore `), s.text());
  });
}
