import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAsker } from '../src/cli.js';

const bin = fileURLToPath(new URL('../bin/fudou-ryouho-workflow.js', import.meta.url));

test('one asker answers several questions from input that arrived at once', async () => {
  const input = new PassThrough();
  const asker = createAsker(input, new PassThrough());
  input.write('first\n  second  \n');
  assert.equal(await asker.ask('one: '), 'first');
  assert.equal(await asker.ask('two: '), 'second');
  input.end();
  assert.equal(await asker.ask('three: '), '');
  asker.close();
});

test('doctor engram --fix reads both answers from a pipe', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw ask '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const data = path.join(home, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
    values: { host: 'user@host', hubHome: '/home/user' }, targets: [],
    engram: { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' },
  }));
  const claude = path.join(home, '.claude.json');
  fs.writeFileSync(claude, '{"mcpServers":{"engram":{"command":"engram","args":["mcp"]}}}');
  // On Windows the repair starts PowerShell three times, each with its own 15 s limit.
  const result = spawnSync(process.execPath, [bin, 'doctor', 'engram', '--fix'], {
    input: 'claude\nyes\n', encoding: 'utf8', timeout: 60000,
    env: { ...process.env, HOME: home, USERPROFILE: home, FUDOU_RYOUHO_WORKFLOW_HOME: data },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(fs.readFileSync(claude, 'utf8'), /engram-launcher/);
});
