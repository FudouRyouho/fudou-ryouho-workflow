import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderModule } from '../src/render.js';
import { MODULES_DIR } from '../src/paths.js';

const values = { host: 'u@h', ghUser: 'gh', unisonRemote: '/x/unison', hubHome: '/home/hubuser' };

test('renders owner values and the windows section', () => {
  const out = renderModule(`${MODULES_DIR}/sync-bare`, values, 'win32');
  assert.ok(out.includes('`<host>`: `u@h`'));
  assert.ok(out.includes('`<gh-user>`: `gh`'));
  assert.ok(out.includes('`<unison-remote>`: `/x/unison`'));
  assert.ok(out.includes('`<hub-home>`: `/home/hubuser`'));
  assert.ok(out.includes('ssh://<host>/<hub-home>/projects'));
  assert.ok(!out.includes('/home/server'));
  assert.ok(out.includes('### Windows'));
  assert.ok(!out.includes('{{'));
});

test('non-windows platforms get the linux section', () => {
  assert.ok(renderModule(`${MODULES_DIR}/sync-bare`, values, 'linux').includes('### Linux'));
});

test('a missing value is an error, never a blank', () => {
  assert.throws(() => renderModule(`${MODULES_DIR}/sync-bare`, { host: 'u@h' }, 'linux'), /ghUser/);
  assert.throws(() => renderModule(`${MODULES_DIR}/sync-bare`, { host: 'u@h', ghUser: 'g', unisonRemote: '/u' }, 'linux'), /hubHome/);
});
