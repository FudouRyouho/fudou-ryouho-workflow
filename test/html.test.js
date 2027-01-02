import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PATCHES } from '../src/html/patches.js';
import { menuOf, sandbox } from './support/pinned-fixture.js';

// A small stand-in for html-skill: the same layout and command.
const CLI = `import { readFileSync, writeFileSync } from "node:fs";
import { mark } from "../ui/mark.mjs";
const [manifest, output] = process.argv.slice(2);
writeFileSync(output, mark + JSON.parse(readFileSync(manifest, "utf8")).title);
`;
const SKILL = `---
name: html-skill
---

2. For a starting layout, copy \`assets/example/\`.
4. From the html-skill repository root run:
   \`node packages/generator/cli.mjs <dir>/page.json <output.html>\`
6. Code needs no install step: the dependencies of \`packages/generator\` ship in its \`vendor/\` folder.

- \`assets/example/\`: a working page to copy.
- \`assets/themes.png\`: every theme, drawn.
`;
const FILES = {
  LICENSE: 'MIT License\n',
  'README.md': 'not copied\n',
  'packages/generator/cli.mjs': CLI,
  'packages/generator/package.json': '{}\n',
  'packages/ui/mark.mjs': 'export const mark = "<!doctype html>";\n',
  'skills/html-skill/SKILL.md': SKILL,
  'skills/html-skill/references/components.md': '# Components\n',
  'skills/html-skill/assets/example/page.json': '{ "title": "Example" }\n',
  'skills/html-skill/assets/themes.png': 'the theme sheet',
};
const MARK = '<!-- fudou-ryouho-workflow:html -->';

const check = (name, body, changes) => test(name, async () => {
  const s = sandbox(changes, { files: FILES, name: 'html-skill', io: (pin) => ({ htmlPin: pin }) });
  s.skill = (...parts) => path.join(s.root, '.claude', 'skills', 'html-skill', ...parts);
  s.list = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
  s.read = (file) => fs.readFileSync(file, 'utf8');
  s.ok = async (...args) => assert.equal(await s.run(args), 0, s.text());
  try { await body(s); } finally { s.rm(); }
});

check('html build copies the pinned release', async (s) => {
  await s.ok('html', 'build');
  assert.deepEqual(s.list(s.built()), ['LICENSE', 'build.json', 'example/page.json', 'packages/generator/cli.mjs', 'packages/generator/package.json',
    'packages/ui/mark.mjs', 'skills/html-skill/SKILL.md', 'skills/html-skill/references/components.md', 'themes.png']);
  assert.equal(s.read(s.built('packages/generator/cli.mjs')), CLI);
  assert.deepEqual(JSON.parse(s.read(s.built('build.json'))), { tag: 'v1.0.0', commit: s.pin.commit, patches: PATCHES.map((p) => p.id) });
  assert.match(s.text(), /v1\.0\.0/);
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'html-skill', 'work')), []);
});

check('html build leaves a copy that is already right alone, without the network', async (s) => {
  await s.ok('html', 'build');
  const dependency = s.built('packages/generator/node_modules/x/index.js');
  fs.mkdirSync(path.dirname(dependency), { recursive: true });
  fs.writeFileSync(dependency, 'installed');
  fs.renameSync(s.upstream, s.upstream + '-gone');
  await s.ok('html', 'build');
  assert.equal(s.read(dependency), 'installed');
  assert.match(s.text(), /already/);
});

check('html build repairs a copy that was changed', async (s) => {
  await s.ok('html', 'build');
  fs.writeFileSync(s.built('packages/generator/cli.mjs'), 'broken');
  await s.ok('html', 'build');
  assert.equal(s.read(s.built('packages/generator/cli.mjs')), CLI);
});

check('html build refuses a tag that does not resolve to the pinned commit', async (s) => {
  assert.equal(await s.run(['html', 'build'], { htmlPin: { ...s.pin, commit: '0'.repeat(40) } }), 1);
  assert.match(s.text(), /not to the pinned 0{40}/);
  assert.ok(!fs.existsSync(s.built()));
});

check('html build keeps the previous copy when the new one generates no page', async (s) => {
  await s.ok('html', 'build');
  const htmlPin = s.release('v2.0.0', { 'packages/generator/cli.mjs': 'console.error("no renderer"); process.exit(1);\n' });
  assert.equal(await s.run(['html', 'build'], { htmlPin }), 1);
  assert.match(s.text(), /no renderer/);
  assert.equal(s.read(s.built('packages/generator/cli.mjs')), CLI);
});

check('html build refuses a generator that succeeds without writing the page', async (s) => {
  assert.equal(await s.run(['html', 'build']), 1);
  assert.match(s.text(), /wrote no page/);
}, { 'packages/generator/cli.mjs': '' });

check('html build checks a highlighted code block with the engine of the copy', async (s) => {
  const before = process.env.WLG_HIGHLIGHT_JS_DIR;
  process.env.WLG_HIGHLIGHT_JS_DIR = path.join(s.root, 'elsewhere');
  try { await s.ok('html', 'build'); } finally {
    if (before === undefined) delete process.env.WLG_HIGHLIGHT_JS_DIR; else process.env.WLG_HIGHLIGHT_JS_DIR = before;
  }
}, { 'packages/generator/cli.mjs': `import { dirname, join } from "node:path";
if (process.env.WLG_HIGHLIGHT_JS_DIR) throw new Error("engine from elsewhere");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const parts = read(process.argv[2]).components.map((file) => read(join(dirname(process.argv[2]), file)));
if (!parts.some((part) => part.type === "code" && part.language !== "plaintext")) throw new Error("no highlighted code");
${CLI}` });

check('html build fails when the skill text it adapts has changed', async (s) => {
  assert.equal(await s.run(['html', 'build']), 1);
  assert.match(s.text(), /Patch "[\w-]+" must match once/);
  assert.ok(!fs.existsSync(s.built()));
}, { 'skills/html-skill/SKILL.md': SKILL.replace('repository root', 'folder') });

check('html build refuses a skill file it could not mark when installed', async (s) => {
  assert.equal(await s.run(['html', 'build']), 1);
  assert.match(s.text(), /skills\/html-skill\/run\.sh/);
}, { 'skills/html-skill/run.sh': 'x' });

check('html install writes marked files that point to the copy', async (s) => {
  await s.ok('html', 'build');
  await s.ok('html', 'install', '--dry-run');
  assert.ok(!fs.existsSync(s.skill()));
  await s.ok('html', 'install');
  assert.deepEqual(s.list(s.skill()), ['SKILL.md', 'references/components.md']);
  for (const file of s.list(s.skill())) assert.ok(s.read(s.skill(file)).includes(MARK), file);
  const text = s.read(s.skill('SKILL.md'));
  const here = s.built().replaceAll('\\', '/');
  assert.ok(text.includes(`node "${here}/packages/generator/cli.mjs" <dir>/page.json <output.html>`), text);
  assert.ok(text.includes(`dependencies of \`${here}/packages/generator\``), text);
  assert.equal(text.split(`\`${here}/example/\``).length, 3, text);
  assert.ok(text.includes(`\`${here}/themes.png\``), text);
  assert.doesNotMatch(text, /repository root|`assets\//);
  s.out.length = 0;
  await s.ok('html', 'install');
  assert.match(s.text(), /unchanged/);
  assert.ok(!fs.existsSync(path.join(s.root, '.claude.json')));
});

check('html install asks for a build when there is none', async (s) => {
  assert.equal(await s.run(['html', 'install']), 1);
  assert.match(s.text(), /html build/);
});

check('html install and uninstall leave a skill of the user alone', async (s) => {
  await s.ok('html', 'build');
  fs.mkdirSync(s.skill(), { recursive: true });
  fs.writeFileSync(s.skill('SKILL.md'), 'mine\n');
  await s.ok('html', 'install');
  assert.match(s.text(), /skipped/i);
  await s.ok('html', 'uninstall');
  assert.deepEqual(s.list(s.skill()), ['SKILL.md']);
  assert.equal(s.read(s.skill('SKILL.md')), 'mine\n');
});

check('html uninstall removes only what was installed, and restore brings it back', async (s) => {
  await s.ok('html', 'build');
  await s.ok('html', 'install');
  const text = s.read(s.skill('SKILL.md'));
  fs.writeFileSync(s.skill('notes.md'), 'mine\n');
  await s.ok('html', 'uninstall', '--dry-run');
  assert.ok(fs.existsSync(s.skill('SKILL.md')));
  await s.ok('html', 'uninstall');
  assert.deepEqual(s.list(s.skill()), ['notes.md']);
  assert.ok(fs.existsSync(s.built()));
  await s.ok('restore', '--latest');
  assert.equal(s.read(s.skill('SKILL.md')), text);
});

check('uninstall --purge deletes the copy and says the skill is still installed', async (s) => {
  await s.ok('html', 'build');
  await s.ok('html', 'install');
  s.out.length = 0;
  await s.ok('uninstall', '--purge', '--file', path.join(s.root, 'none.md'));
  assert.ok(!fs.existsSync(path.join(s.data, 'html-skill')));
  assert.match(s.text(), /html uninstall/);
  assert.doesNotMatch(s.text(), /design uninstall/);
});

check('html takes only its own actions and --dry-run where it writes to Claude Code', async (s) => {
  for (const args of [[], ['deps'], ['build', '--dry-run'], ['install', '--force'], ['install', '--dry-run', 'x'], ['build', '--json']]) {
    s.out.length = 0;
    assert.equal(await s.run(['html', ...args]), 1, args.join(' '));
    assert.match(s.text(), /Usage: fudou-ryouho-workflow html|--json/);
  }
});

check('the HTML pages menu runs the commands, and Esc or No writes nothing', async (s) => {
  const menu = menuOf(s);
  const { prompts } = await menu(['html', null, 'html', 'build', false, 'exit']);
  assert.ok(prompts[0].options.some((option) => option.value === 'html' && option.label === 'HTML pages'));
  assert.deepEqual(prompts[1].options.map((option) => option.value), ['build', 'install', 'uninstall']);
  assert.match(prompts.find((prompt) => /download/i.test(prompt.message)).message, /html-skill/);
  assert.equal(fs.existsSync(s.data), false);

  const early = await menu(['html', 'install', 'exit']);
  assert.match(early.text, /html build/);
  assert.equal(early.confirms.length, 0);

  const refused = await menu(['html', 'build', true, 'html', 'install', false, 'exit']);
  assert.match(refused.text, /Copied html-skill v1\.0\.0/);
  assert.match(refused.text, /would be created: .*html-skill/);
  assert.equal(fs.existsSync(s.skill()), false);

  await menu(['html', 'install', true, 'exit']);
  assert.ok(fs.existsSync(s.skill('SKILL.md')));
  await menu(['html', 'uninstall', true, 'exit']);
  assert.equal(fs.existsSync(s.skill()), false);
  assert.ok(fs.existsSync(s.built()), 'the copy stays');
});
