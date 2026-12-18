import { test } from 'node:test';
import assert from 'node:assert/strict';
import { injectSection, openMarker, closeMarker } from '../src/markers.js';

const O = openMarker('m');
const C = closeMarker('m');

test('marker format: opener has no slash, closer has one', () => {
  assert.equal(O, '<!-- fudou-ryouho-workflow:m -->');
  assert.equal(C, '<!-- /fudou-ryouho-workflow:m -->');
});

test('appends a block to an empty file', () => {
  assert.equal(injectSection('', 'm', 'rule'), `${O}\nrule\n${C}\n`);
});

test('appends after existing content separated by a blank line', () => {
  assert.equal(injectSection('# mine\n', 'm', 'rule'), `# mine\n\n${O}\nrule\n${C}\n`);
});

test('replaces only the content between markers', () => {
  const before = `# top\n\n${O}\nold\n${C}\n\n# bottom\n`;
  assert.equal(injectSection(before, 'm', 'new'), `# top\n\n${O}\nnew\n${C}\n\n# bottom\n`);
});

test('is idempotent', () => {
  const once = injectSection('# mine\n', 'm', 'rule');
  assert.equal(injectSection(once, 'm', 'rule'), once);
});

test('empty content removes the block and leaves the rest', () => {
  const before = `# top\n\n${O}\nold\n${C}\n\n# bottom\n`;
  assert.equal(injectSection(before, 'm', ''), '# top\n\n# bottom\n');
});

test('other module blocks are untouched', () => {
  const other = `${openMarker('x')}\nkeep\n${closeMarker('x')}\n`;
  const out = injectSection(other, 'm', 'rule');
  assert.ok(out.startsWith(other));
  assert.ok(out.includes(`${O}\nrule\n${C}`));
});

test('preserves CRLF line endings', () => {
  const out = injectSection(`# top\r\n\r\n${O}\r\nold\r\n${C}\r\n`, 'm', 'a\nb');
  assert.equal(out, `# top\r\n\r\n${O}\r\na\r\nb\r\n${C}\r\n`);
});

test('refuses orphan, duplicated or reversed markers', () => {
  assert.throws(() => injectSection(`${O}\nx\n`, 'm', 'r'), /orphan|unbalanced/i);
  assert.throws(() => injectSection(`${C}\n${O}\n`, 'm', 'r'), /order/i);
  assert.throws(() => injectSection(`${O}\n${C}\n${O}\n${C}\n`, 'm', 'r'), /duplicate/i);
});

test('refuses content that contains its own marker strings', () => {
  assert.throws(() => injectSection('', 'm', `x\n${O}\n`), /marker/i);
});
