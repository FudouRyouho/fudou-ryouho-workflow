import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { main } from '../src/cli.js';

function lab(t, engram) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'frw-status-engram-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'data');
  const env = { ...process.env, HOME: root, USERPROFILE: root, GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, 'empty'), FUDOU_RYOUHO_WORKFLOW_HOME: dir };
  const folder = path.join(root, 'study');
  execFileSync('git', ['init', '-q', '-b', 'master', folder], { env });
  execFileSync('git', ['-C', folder, 'remote', 'add', 'origin', 'lab@hub:projects/study/study.git'], { env });
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    values: { host: 'lab@hub', hubHome: '~', unisonRemote: '/bin/unison' }, targets: [],
    ...(engram && { engram }),
  }));
  async function run(args, hooks = {}) {
    const out = [];
    const code = await main(['project', 'status', folder, ...args], {
      env, home: root, log: line => out.push(line), statusSSH: () => 'missing', ...hooks,
    });
    return { code, out };
  }
  return { run, folder };
}

const remote = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://127.0.0.1:7437' };

test('project status engram reports the verified identity without Git, Unison or SSH', async t => {
  const { run, folder } = lab(t);
  const seen = [];
  const { code, out } = await run(['engram'], {
    statusIdentity: cwd => { seen.push(cwd); return 'study'; },
    statusSSH: () => { throw new Error('SSH must not run'); },
  });
  assert.equal(code, 0, out.join('\n'));
  assert.deepEqual(seen, [folder]);
  assert.deepEqual(out, ['Project: study', 'Engram', '  Identity  study']);
});

test('project status engram flags an unverified identity and keeps the JSON shape', async t => {
  const { run } = lab(t);
  const refuse = () => { throw new Error('No verified Engram identity; refusing remote connection.'); };
  const text = await run(['engram'], { statusIdentity: refuse });
  assert.equal(text.code, 2);
  assert.ok(text.out.includes('Engram'));
  assert.ok(text.out.some(line => /^ {2}Identity {2}Not verified/.test(line)), text.out.join('\n'));
  const json = await run(['engram', '--json'], { statusIdentity: refuse });
  const report = JSON.parse(json.out.join(''));
  assert.equal(report.code, 2);
  assert.equal(report.engram.code, 2);
  assert.match(report.engram.reason, /Not verified/);
  assert.equal(report.git, undefined);
});

test('default project status adds Engram only when remote Engram is configured', async t => {
  const plain = lab(t);
  const before = await plain.run([], { statusIdentity: () => 'study' });
  assert.equal(before.out.includes('Engram'), false);
  assert.ok(before.out.includes('Git'));
  assert.ok(before.out.includes('Unison'));

  const configured = lab(t, remote);
  const after = await configured.run([], { statusIdentity: () => 'study' });
  assert.ok(after.out.includes('Git'));
  assert.ok(after.out.includes('Unison'));
  assert.ok(after.out.includes('Engram'));
  assert.ok(after.out.includes('  Identity  study'));
  assert.equal(after.code, before.code);
});

test('git and unison channels never run the Engram check', async t => {
  const { run } = lab(t, remote);
  for (const channel of ['git', 'unison']) {
    const { out } = await run([channel], { statusIdentity: () => { throw new Error('must not run'); } });
    assert.equal(out.includes('Engram'), false, channel);
  }
});
