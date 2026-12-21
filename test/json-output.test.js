import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { jsonResult, jsonError } from '../src/json-output.js';

function lab(t, config) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw json '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config ?? { values: { host: 'u@h', hubHome: '/h' }, targets: [] }));
  return async (argv, io = {}) => {
    const logs = [];
    const code = await main(argv, { home, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' }, platform: 'linux',
      log: s => logs.push(s), ask: async () => { throw new Error('no prompt expected'); }, version: '0.5.1',
      fetchLatest: async () => 'v0.6.0', run: () => 'unison version 2.54.0\n', ...io });
    assert.equal(logs.length, 1, logs.join('\n'));
    return { code, body: JSON.parse(logs[0]) };
  };
}

const engram = { values: { host: 'u@h', hubHome: '/h', unisonRemote: '/opt/unison-2.54.0/unison' }, targets: [],
  engram: { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://127.0.0.1:1' } };

test('envelope: one success shape and one error shape', () => {
  assert.deepEqual(JSON.parse(jsonResult(0, { a: 1 })), { schema: 1, ok: true, code: 0, data: { a: 1 } });
  assert.deepEqual(JSON.parse(jsonResult(2, { a: 1 })), { schema: 1, ok: false, code: 2, data: { a: 1 } });
  assert.deepEqual(JSON.parse(jsonError('boom')), { schema: 1, ok: false, code: 1, error: 'boom' });
});

test('project commands answer with the envelope, errors included', async t => {
  const run = lab(t);
  const list = await run(['project', 'list', '--json']);
  assert.equal(list.code, 0);
  assert.deepEqual(list.body, { schema: 1, ok: true, code: 0, data: { roots: [], projects: [] } });
  const missing = await run(['project', 'show', 'nope', '--json']);
  assert.equal(missing.code, 1);
  assert.equal(missing.body.ok, false);
  assert.match(missing.body.error, /not registered/i);
});

test('doctor --json: unconfigured, and local checks without file contents', async t => {
  const none = await lab(t)(['doctor', '--json']);
  assert.equal(none.code, 0);
  assert.equal(none.body.data.configured, false);
  assert.ok(Array.isArray(none.body.data.setup));
  const run = lab(t, engram);
  const full = await run(['doctor', 'engram', '--projects', '--json']);
  assert.equal(full.code, 0);
  assert.deepEqual(full.body.data.tools.map(x => x.name), ['engram', 'jq', 'ssh']);
  assert.deepEqual(full.body.data.projects, []);
  assert.equal(full.body.data.remote, null);
  for (const row of full.body.data.agents) assert.deepEqual(Object.keys(row).sort(), ['detail', 'name', 'status']);
  const remote = await run(['doctor', 'engram', '--remote', '--json']);
  assert.equal(remote.body.data.remote.http.status, 'unknown');
  assert.equal(remote.body.data.projects, null);
});

test('doctor --fix and upgrade --sync refuse --json', async t => {
  const run = lab(t, engram);
  const fix = await run(['doctor', 'engram', '--fix', '--json']);
  assert.equal(fix.code, 1);
  assert.match(fix.body.error, /--json/);
  const sync = await run(['upgrade', '--sync', '--json']);
  assert.equal(sync.code, 1);
  assert.match(sync.body.error, /--json/);
});

test('upgrade --json returns the two checks', async t => {
  const result = await lab(t, engram)(['upgrade', '--json']);
  assert.equal(result.code, 0);
  assert.deepEqual(result.body.data.cli, { current: '0.5.1', latest: '0.6.0', updateAvailable: true,
    command: 'npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.6.0' });
  assert.deepEqual(result.body.data.unison, { found: true, local: '2.54.0', expected: '2.54.0' });
});

test('project status keeps its exit code inside the envelope', async t => {
  const run = lab(t);
  const status = await run(['project', 'status', '--json'], { statusSSH: () => { throw new Error('no ssh'); } });
  assert.equal(status.body.schema, 1);
  assert.equal(status.body.code, status.code);
  assert.equal(status.body.ok, status.code === 0);
  assert.equal('code' in status.body.data, false);
});
