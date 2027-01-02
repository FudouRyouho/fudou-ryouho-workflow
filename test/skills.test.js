import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MODULES_DIR } from '../src/paths.js';
import { menuOf, sandbox } from './support/pinned-fixture.js';

const MARK = '<!-- fudou-ryouho-workflow:skills -->';
const SKILLS = ['grill-mvp', 'grilling', 'versioning'];
const filesIn = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort() : [];
const SHIPPED = SKILLS.flatMap((skill) => filesIn(path.join(MODULES_DIR, skill)).map((file) => `${skill}/${file}`)).sort();

const check = (name, body) => test(name, async () => {
  const s = sandbox();
  s.skills = (...parts) => path.join(s.root, '.claude', 'skills', ...parts);
  s.read = (file) => fs.readFileSync(s.skills(file), 'utf8');
  s.ok = async (...args) => { s.out.length = 0; assert.equal(await s.run(args), 0, s.text()); };
  try { await body(s); } finally { s.rm(); }
});

test('the shipped skills hold only Markdown, which can carry the mark, and only the user starts them', () => {
  assert.deepEqual(SHIPPED.filter((file) => !file.endsWith('.md')), []);
  for (const skill of SKILLS) assert.match(fs.readFileSync(path.join(MODULES_DIR, skill, 'SKILL.md'), 'utf8'), /^disable-model-invocation: true$/m, skill);
});

check('skills install writes the three skills, marked, and a second run changes nothing', async (s) => {
  await s.ok('skills', 'install', '--dry-run');
  assert.match(s.text(), /would be created/);
  assert.deepEqual(filesIn(s.skills()), []);
  await s.ok('skills', 'install');
  assert.deepEqual(filesIn(s.skills()), SHIPPED);
  for (const file of SHIPPED) {
    const source = fs.readFileSync(path.join(MODULES_DIR, file), 'utf8').trimEnd();
    assert.equal(s.read(file), `${source}\n\n${MARK}\n`, file);
  }
  await s.ok('skills', 'install');
  assert.doesNotMatch(s.text(), /created|updated|[Ss]kipped/);
  assert.match(s.text(), /unchanged/);
});

check('skills install and uninstall leave a skill of the user alone and handle the others', async (s) => {
  fs.mkdirSync(s.skills('grilling'), { recursive: true });
  fs.writeFileSync(s.skills('grilling', 'SKILL.md'), 'mine\n');
  await s.ok('skills', 'install');
  assert.match(s.text(), /skipped/i);
  assert.ok(fs.existsSync(s.skills('versioning', 'SKILL.md')));
  await s.ok('skills', 'uninstall');
  assert.deepEqual(filesIn(s.skills()), ['grilling/SKILL.md']);
  assert.equal(s.read('grilling/SKILL.md'), 'mine\n');
});

check('skills uninstall removes only what was installed, and restore brings it back', async (s) => {
  await s.ok('skills', 'install');
  const text = s.read('versioning/SKILL.md');
  fs.writeFileSync(s.skills('versioning', 'notes.md'), 'mine\n');
  await s.ok('skills', 'uninstall', '--dry-run');
  assert.deepEqual(filesIn(s.skills()).length, SHIPPED.length + 1);
  await s.ok('skills', 'uninstall');
  assert.deepEqual(filesIn(s.skills()), ['versioning/notes.md']);
  await s.ok('restore', '--latest');
  assert.equal(s.read('versioning/SKILL.md'), text);
  await s.ok('skills', 'uninstall');
  await s.ok('skills', 'uninstall');
  assert.match(s.text(), /Nothing to remove/);
});

check('uninstall --purge says the skills are still installed', async (s) => {
  await s.ok('skills', 'install');
  await s.ok('uninstall', '--purge', '--file', path.join(s.root, 'none.md'));
  assert.match(s.text(), /"skills uninstall"/);
  assert.deepEqual(filesIn(s.skills()), SHIPPED);
});

check('skills takes only its own actions', async (s) => {
  for (const args of [[], ['build'], ['install', '--force'], ['install', 'grilling'], ['uninstall', '--dry-run', 'x']]) {
    s.out.length = 0;
    assert.equal(await s.run(['skills', ...args]), 1, args.join(' '));
    assert.match(s.text(), /Usage: fudou-ryouho-workflow skills/);
  }
  assert.deepEqual(filesIn(s.skills()), []);
});

check('the Skills menu shows a preview first, and Esc or No writes nothing', async (s) => {
  const menu = menuOf(s);
  const { prompts } = await menu(['skills', null, 'skills', 'install', false, 'exit']);
  assert.ok(prompts[0].options.some((option) => option.value === 'skills' && option.label === 'Skills'));
  assert.deepEqual(prompts[1].options.map((option) => option.value), ['install', 'uninstall']);
  assert.deepEqual(filesIn(s.skills()), []);
  await menu(['skills', 'install', true, 'exit']);
  assert.deepEqual(filesIn(s.skills()), SHIPPED);
  await menu(['skills', 'uninstall', true, 'exit']);
  assert.deepEqual(filesIn(s.skills()), []);
});
