import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renameFolder } from '../src/pinned/rename.js';
import { designFolders } from '../src/design/folders.js';
import { PIN } from '../src/design/upstream.js';
import { fetchSource } from '../src/pinned/source.js';
import { COMMENTS, DESIGN } from '../src/design/mcp.js';
import { ENGINE, SERVER, sandbox } from './support/pinned-fixture.js';

const check = (name, changes, body) => test(name, async () => {
  const s = sandbox(changes);
  try { await body(s); } finally { s.rm(); }
});
const leftovers = (s) => fs.readdirSync(path.join(s.data, 'design'), { recursive: true }).filter((name) => !/^(source\.git|current|work$)/.test(name) || /^current\.previous/.test(name));

check('design build makes a runnable copy of the pinned engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.ok(s.text().includes('v1.0.0'));
  assert.ok(s.text().includes(s.built()));
  const files = fs.readdirSync(s.built(), { recursive: true }).map((f) => f.replaceAll('\\', '/')).sort();
  assert.deepEqual(files, ['LICENSE', 'assets', 'assets/design-canvas', 'assets/design-canvas/canvas.js', 'assets/design-canvas/index.html',
    'build.json', 'lib', 'lib/gentle-design.js', 'lib/server.js', 'package.json',
    'skills', 'skills/gentle-design', 'skills/gentle-design/SKILL.md', 'skills/gentle-ui-design', 'skills/gentle-ui-design/SKILL.md',
    'skills/gentle-ui-design/references', 'skills/gentle-ui-design/references/motion.md']);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.built('build.json'), 'utf8')), { tag: 'v1.0.0', commit: s.pin.commit, patches: [] });
  assert.equal((await import(pathToFileURL(s.built('lib', 'gentle-design.js')))).LABEL, 'original label');
  assert.deepEqual(leftovers(s), []);
});

check('design build works again without the network once the pin is fetched', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  fs.renameSync(s.upstream, s.upstream + '-gone');
  assert.equal(await s.run(['design', 'build']), 0, s.text());
});

test('a folder still held by another program is renamed once it is free', () => {
  const refuse = (code) => { throw Object.assign(new Error(code), { code }); };
  const waits = [];
  let calls = 0;
  renameFolder('a', 'b', { rename: () => { if (++calls < 4) refuse('EPERM'); }, wait: (ms) => waits.push(ms) });
  assert.deepEqual(waits, [50, 100, 200]);
  calls = 0;
  assert.throws(() => renameFolder('a', 'b', { rename: () => { calls++; refuse('EPERM'); }, wait() {} }), { code: 'EPERM' });
  assert.equal(calls, 14);
  assert.throws(() => renameFolder('a', 'b', { rename: () => refuse('ENOENT'), wait: () => assert.fail('no wait') }), { code: 'ENOENT' });
});

check('design build fetches again when the pin moves', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const next = s.release('v2.0.0', { 'lib/gentle-design.ts': ENGINE.replace('original label', 'second label') });
  assert.equal(await s.run(['design', 'build'], { designPin: next }), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /second label/);
});

check('design build refuses a tag that does not resolve to the pinned commit', {}, async (s) => {
  const moved = { ...s.pin, commit: '0'.repeat(40) };
  assert.equal(await s.run(['design', 'build'], { designPin: moved }), 1);
  assert.match(s.text(), /v1\.0\.0 .*points to .*, not to the pinned 0{40}/);
  assert.ok(!fs.existsSync(s.built()));
  assert.deepEqual(leftovers(s), []);
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design')), ['work']);
});

for (const [name, line, specifier] of [
  ['a package', 'import { x } from "left-pad";', 'left-pad'],
  ['a package imported for its effects', 'import "left-pad";', 'left-pad'],
  ['a package imported on demand', 'export const load = () => import("left-pad");', 'left-pad'],
  ['a file outside the repository', 'export * from "../../other.ts";', '../../other.ts'],
  ['a missing file', 'export { y } from "./gone.ts";', 'gone.ts'],
]) {
  check('design build fails on an import of ' + name, { 'lib/server.ts': line + '\n' + SERVER }, async (s) => {
    assert.equal(await s.run(['design', 'build']), 1);
    assert.ok(s.text().includes(specifier), s.text());
    assert.ok(s.text().includes('lib/server.ts'), s.text());
    assert.ok(!fs.existsSync(s.built()));
  });
}

const patch = (over) => ({ id: 'label', file: 'lib/gentle-design.ts', find: 'original label', replace: 'patched $& label', reason: 'test', ...over });

check('patches change the build output and never the source', {}, async (s) => {
  const asset = patch({ id: 'asset', file: 'assets/design-canvas/canvas.js', find: '"canvas"', replace: '"here"' });
  assert.equal(await s.run(['design', 'build'], { designPatches: [patch(), asset] }), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /"patched \$& label"/);
  assert.match(fs.readFileSync(s.built('assets', 'design-canvas', 'canvas.js'), 'utf8'), /"here"/);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.built('build.json'), 'utf8')).patches, ['label', 'asset']);
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /original label/);
});

for (const [name, over, found] of [
  ['matches nothing', { find: 'no such text' }, /"label".*found 0 times/],
  ['matches more than once', { find: 'comments' }, /"label".*found \d+ times/],
  ['names a file outside the build', { file: 'lib/unrelated.ts' }, /"label".*lib\/unrelated\.ts/],
]) {
  check('design build fails and names a patch that ' + name, {}, async (s) => {
    assert.equal(await s.run(['design', 'build'], { designPatches: [patch(over)] }), 1);
    assert.match(s.text(), found);
    assert.ok(!fs.existsSync(s.built()));
  });
}

check('a build that fails its smoke test leaves the previous one in use', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const before = fs.readFileSync(s.built('build.json'), 'utf8');
  const broken = s.release('v2.0.0', { 'lib/server.ts': SERVER.replace('/* DELIVER */', 'if (route.endsWith("/variant")) return send(202, { ok: true, queued: true });') });
  assert.equal(await s.run(['design', 'build'], { designPin: broken }), 1);
  assert.match(s.text(), /smoke test.*variant/i);
  assert.equal(fs.readFileSync(s.built('build.json'), 'utf8'), before);
  assert.deepEqual(leftovers(s), []);
});

check('the smoke test catches an asset the canvas does not serve', { 'lib/server.ts': SERVER.replace('/* DELIVER */', '').replace('if (route.startsWith("assets/"))', 'if (route === "assets/canvas.js") return send(404, "no");\n\t\tif (route.startsWith("assets/"))') }, async (s) => {
  assert.equal(await s.run(['design', 'build']), 1);
  assert.match(s.text(), /smoke test.*canvas\.js/i);
});

check('design build says which Node it needs when types cannot be stripped', {}, async (s) => {
  assert.equal(await s.run(['design', 'build'], { stripTypes: null }), 1);
  assert.match(s.text(), /Node 22\.13 or later/);
  assert.ok(!fs.existsSync(s.data));
});

check('design refuses anything but build', {}, async (s) => {
  for (const args of [['design'], ['design', 'nope'], ['design', 'build', '--force']]) {
    s.out.length = 0;
    assert.equal(await s.run(args), 1);
    assert.match(s.text(), /Usage: fudou-ryouho-workflow design build\|/);
  }
  assert.ok(!fs.existsSync(s.data));
});

check('uninstall --purge also deletes the design engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const args = ['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge'];
  assert.equal(await s.run([...args, '--dry-run']), 0, s.text());
  assert.ok(fs.existsSync(s.built()));
  assert.equal(await s.run(args), 0, s.text());
  assert.ok(!fs.existsSync(s.data));
});

check('uninstall --purge keeps files it does not know next to the design engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const mine = path.join(s.data, 'design', 'mine.html');
  fs.writeFileSync(mine, 'keep');
  assert.equal(await s.run(['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge']), 0, s.text());
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design')), ['mine.html']);
});

check('uninstall --purge deletes the work folder of an interrupted build, and nothing by its looks', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const design = path.join(s.data, 'design');
  const make = (name) => {
    fs.mkdirSync(path.join(design, name), { recursive: true });
    fs.writeFileSync(path.join(design, name, 'file'), 'x');
  };
  make('work/build-aB3xYz');
  const theirs = ['build-assets', 'fetch-aB3xYz', 'workshop'];
  theirs.forEach(make);
  const purge = ['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge'];
  assert.equal(await s.run([...purge, '--dry-run']), 0, s.text());
  assert.ok(s.text().includes('would delete: ' + path.join(design, 'work')), s.text());
  assert.ok(fs.existsSync(path.join(design, 'work', 'build-aB3xYz')));
  assert.equal(await s.run(purge), 0, s.text());
  assert.deepEqual(fs.readdirSync(design).sort(), theirs);
});

check('uninstall --purge leaves a file named design alone', {}, async (s) => {
  fs.mkdirSync(s.data);
  fs.writeFileSync(path.join(s.data, 'design'), 'mine');
  assert.equal(await s.run(['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge']), 0, s.text());
  assert.equal(fs.readFileSync(path.join(s.data, 'design'), 'utf8'), 'mine');
});

check('design build works only inside its work folder, also twice at once', {}, async (s) => {
  const made = [];
  const real = fs.mkdtempSync;
  fs.mkdtempSync = (prefix, ...rest) => { made.push(path.dirname(prefix)); return real(prefix, ...rest); };
  try {
    assert.deepEqual(await Promise.all([s.run(['design', 'build']), s.run(['design', 'build'])]), [0, 0], s.text());
  } finally { fs.mkdtempSync = real; }
  const design = path.join(s.data, 'design');
  const inside = made.filter((dir) => dir.startsWith(s.data));
  assert.equal(inside.length, 3, 'one download and two builds');
  assert.ok(inside.every((dir) => dir === path.join(design, 'work')), inside.join());
  assert.ok(fs.existsSync(s.built('lib', 'gentle-design.js')));
  assert.deepEqual(leftovers(s), []);
});

test('the pin names a tag and a full commit', () => {
  assert.match(PIN.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(PIN.commit, /^[0-9a-f]{40}$/);
});

// Network: clones the real gentle-shell. Run it when the pin or a patch changes.
test('design build works with the pinned gentle-shell', { skip: !process.env.FRW_DESIGN_UPSTREAM && 'set FRW_DESIGN_UPSTREAM=1' }, async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['design', 'build'], { designPin: undefined, designPatches: undefined }), 0, s.text());
    // Texts for Pi: its commands and session, outside comments. What only its own adapter uses stays.
    const pi = /\/gentle:design|\bPi\b|codemode/;
    const shown = [...fs.readdirSync(s.built('assets', 'design-canvas')).map((f) => 'assets/design-canvas/' + f), 'skills/gentle-design/SKILL.md'];
    for (const file of shown) {
      const lines = fs.readFileSync(s.built(file), 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line));
      assert.deepEqual(lines.filter((line) => pi.test(line)), [], file);
    }
    // The MCP tools restate the parameters of the Pi tools; this notices when upstream changes them.
    const adapter = fetchSource({ folders: designFolders(s.data).contents, pin: PIN, log() {} }).read('extensions/gentle-design.ts').toString('utf8');
    for (const [name, tool] of [['DesignParams', DESIGN], ['DesignCommentsParams', COMMENTS]]) {
      const block = adapter.split(`const ${name} = Type.Object({`)[1].split('\n});')[0];
      assert.deepEqual([...block.matchAll(/^\t(\w+):/gm)].map((m) => m[1]), Object.keys(tool.inputSchema));
    }
  } finally { s.rm(); }
});
