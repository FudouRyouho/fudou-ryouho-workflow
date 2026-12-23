import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE, sandbox } from './support/design-fixture.js';

// One upstream repository serves every test; each one publishes its own release.
const s = sandbox();
test.after(() => s.rm());

const LABEL = { id: 'label', file: 'lib/gentle-design.ts', find: 'original label', replace: 'ours', reason: 'test' };
let version = 1;

async function check(changes, designPatches = [LABEL]) {
  const tag = `v1.${version++}.0`;
  s.release(tag, changes);
  s.out.length = 0;
  const code = await s.run(['design', 'check'], { fetchLatest: async () => tag, designPatches });
  return { tag, code, text: s.text() };
}

test('design check says when the pin is the latest release, and writes nothing', async () => {
  assert.equal(await s.run(['design', 'check'], { fetchLatest: async () => 'v1.0.0' }), 0, s.text());
  assert.match(s.text(), /v1\.0\.0.*latest/);
  assert.equal(fs.existsSync(s.data), false);
});

test('design check says the pin is safe to move when nothing of the design changed', async () => {
  const { tag, code, text } = await check({ 'lib/unrelated.ts': 'export const unrelated: number = 2;\n', 'skills/other/SKILL.md': 'changed\n' });
  assert.equal(code, 0, text);
  assert.ok(text.includes(tag));
  assert.match(text, /safe to try/);
  assert.doesNotMatch(text, /unrelated|other/);
});

test('design check names every kind of design change, and leaves the build alone', async () => {
  const { code, text } = await check({
    'lib/gentle-design.ts': 'import "./extra.ts";\n' + ENGINE,
    'lib/extra.ts': 'export const extra: number = 1;\n',
    'assets/design-canvas/canvas.js': null,
    'skills/gentle-ui-design/SKILL.md': 'new text\n',
    'extensions/gentle-design.ts': 'export {};\n',
  });
  assert.equal(code, 0, text);
  for (const line of ['changed: lib/gentle-design.ts', 'added: lib/extra.ts', 'removed: assets/design-canvas/canvas.js',
    'changed: skills/gentle-ui-design/SKILL.md', 'added: extensions/gentle-design.ts']) assert.ok(text.includes(line), line + '\n' + text);
  assert.doesNotMatch(text, /safe to try|unrelated/);
  assert.match(text, /patches still match/);
  assert.equal(fs.existsSync(s.built()), false);
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design')), ['source.git', 'work']);
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design', 'work')), []);
});

test('design check names each patch that no longer matches', async () => {
  const gone = { ...LABEL, id: 'gone', file: 'assets/design-canvas/canvas.js' };
  const { code, text } = await check({ 'lib/gentle-design.ts': ENGINE.replace('original label', 'other words') }, [LABEL, gone]);
  assert.equal(code, 0, text);
  assert.match(text, /label \(lib\/gentle-design\.ts\): found 0 times/);
  assert.match(text, /gone \(assets\/design-canvas\/canvas\.js\): the file is gone/);
});

test('design check says when the new release could not be built', async () => {
  const { code, text } = await check({ 'lib/gentle-design.ts': 'import "left-pad";\n' + ENGINE });
  assert.equal(code, 0, text);
  assert.match(text, /would not build: .*left-pad/);
});

test('design check fails when the latest release cannot be read', async () => {
  s.out.length = 0;
  assert.equal(await s.run(['design', 'check'], { fetchLatest: async () => { throw new Error('offline'); } }), 1);
  assert.match(s.text(), /offline/);
  s.out.length = 0;
  assert.equal(await s.run(['design', 'check'], { fetchLatest: async () => '--upload-pack=x' }), 1);
  assert.match(s.text(), /release name/);
});
