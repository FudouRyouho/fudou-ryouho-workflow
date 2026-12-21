import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diagnose } from '../src/doctor.js';

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw diagnose '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const config = { values: {}, targets: [], engram: { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' } };
  const io = { dir: home, home, env: { PATH: '' }, log: () => assert.fail('diagnose must not print') };
  return { config, io };
}

test('diagnose returns the global checks as data and prints nothing', t => {
  const { config, io } = setup(t);
  const report = diagnose(config, io, {});
  assert.deepEqual(report.tools, [
    { name: 'engram', available: false },
    { name: 'jq', available: false },
    { name: 'ssh', available: false },
  ]);
  assert.ok(Array.isArray(report.agents));
  assert.ok(report.agents.every(row => row.name && row.status));
  assert.equal(report.projects, null);
});

test('diagnose adds the project rows only for a project scope', t => {
  const { config, io } = setup(t);
  const report = diagnose(config, io, { flag: '--projects' });
  assert.deepEqual(report.projects, []);
});
