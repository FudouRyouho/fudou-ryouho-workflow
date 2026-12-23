import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const map = read('docs', 'architecture.md');
const commandMap = map.split('## 1. Command map')[1].split('## 2.')[0];
const flows = fs.readdirSync(path.join(root, 'docs', 'flows')).filter(f => f.endsWith('.md'));

test('every command in the help appears in the command map', async () => {
  const lines = [];
  await main([], { interactive: false, log: line => lines.push(line) });
  const commands = new Set((lines.join('\n').match(/^ {2}fudou-ryouho-workflow [a-z]+/gm) ?? [])
    .map(line => line.trim().split(' ')[1]));
  assert.ok(commands.size >= 11, [...commands].join(', '));
  for (const command of commands) {
    assert.ok(commandMap.includes('| `' + command + '` |'), command + ' is missing from the command map');
  }
});

test('every src module is listed in the module table', () => {
  const modules = fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter(f => f.endsWith('.js')).map(f => f.replaceAll('\\', '/'));
  assert.ok(modules.length >= 20);
  for (const file of modules) {
    assert.ok(map.includes('| `' + file + '` |'), file + ' is missing from docs/architecture.md');
  }
});

test('the module table lists no module that no longer exists', () => {
  const table = map.split('## 2. Layers and modules')[1].split('## 3.')[0];
  const listed = [...table.matchAll(/^\| `([\w/-]+\.js)` \|/gm)].map(m => m[1]);
  assert.ok(listed.length >= 20);
  for (const file of listed) {
    assert.ok(fs.existsSync(path.join(root, 'src', file)), file + ' is in docs/architecture.md but not in src/');
  }
});

test('imports never go up a layer', () => {
  const LAYERS = ['Entry', 'Commands', 'Services', 'Foundation'];
  const layer = new Map([...map.matchAll(/^\| `([\w/-]+\.js)` \| (\w+) \|/gm)].map(m => [m[1], LAYERS.indexOf(m[2])]));
  const wrong = [];
  for (const [file, from] of layer) {
    assert.ok(from >= 0, file + ' has no known layer');
    for (const [, target] of read('src', file).matchAll(/\b(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
      const name = path.posix.join(path.posix.dirname(file), target);
      assert.ok(layer.has(name), file + ' imports ' + name + ', which is not in the module table');
      if (layer.get(name) < from) wrong.push(file + ' -> ' + name);
    }
  }
  assert.deepEqual(wrong, []);
});

test('top-level menu entries appear in the menu tree', () => {
  const menu = read('src', 'tui.js').split("message: 'What do you want to do?'")[1].split('] });')[0];
  const labels = [...menu.matchAll(/label: '([^']+)'/g)].map(m => m[1]);
  assert.ok(labels.length >= 9, labels.join(', '));
  for (const label of labels) assert.ok(map.includes(label), label + ' is missing from the menu tree');
});

test('diagrams are present, fences are closed and every flow is linked', () => {
  for (const file of ['architecture.md', ...flows.map(f => path.join('flows', f))]) {
    const text = read('docs', file);
    assert.equal((text.match(/^```/gm) ?? []).length % 2, 0, file + ' has an unclosed fence');
    assert.match(text, /^```mermaid$/m, file + ' has no diagram');
  }
  assert.ok(flows.length >= 3);
  for (const flow of flows) assert.ok(map.includes('(flows/' + flow + ')'), flow + ' is not linked from the map');
});
