import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw refuse '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'rules.md');
  const other = path.join(home, 'other.md');
  fs.writeFileSync(other, 'mine\n');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    values: { host: 'u@h', ghUser: 'g', unisonRemote: '/u', hubHome: '/h' }, targets: [{ file: other }, { file }] }));
  const cli = async (...argv) => {
    const logs = [];
    const code = await main(argv, { home, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' }, interactive: false, log: (s) => logs.push(s) });
    return { code, text: logs.join('\n') };
  };
  return { home, file, other, cli };
}

test('sync refuses a file that is not UTF-8 and writes nothing', async (t) => {
  const { home, file, other, cli } = fixture(t);
  const latin = Buffer.from('caf\xe9\n', 'latin1');
  fs.writeFileSync(file, latin);
  const { code, text } = await cli('sync');
  assert.equal(code, 1);
  assert.match(text, /rules\.md is not UTF-8/);
  assert.ok(fs.readFileSync(file).equals(latin));
  assert.equal(fs.readFileSync(other, 'utf8'), 'mine\n');
  assert.ok(!fs.existsSync(path.join(home, 'backups')));
});

test('uninstall refuses a file that is not UTF-8, even with --purge', async (t) => {
  const { home, file, cli } = fixture(t);
  fs.writeFileSync(file, '# mine\n');
  assert.equal((await cli('sync')).code, 0);
  fs.appendFileSync(file, Buffer.from('caf\xe9\n', 'latin1'));
  const before = fs.readFileSync(file);
  const { code, text } = await cli('uninstall', '--purge');
  assert.equal(code, 1);
  assert.match(text, /rules\.md is not UTF-8/);
  assert.ok(fs.readFileSync(file).equals(before));
  assert.ok(fs.existsSync(path.join(home, 'config.json')));
  assert.ok(fs.existsSync(path.join(home, 'backups')));
});

test('sync keeps a byte order mark', async (t) => {
  const { file, cli } = fixture(t);
  fs.writeFileSync(file, '\uFEFF# mine\n');
  assert.equal((await cli('sync')).code, 0);
  assert.ok(fs.readFileSync(file, 'utf8').startsWith('\uFEFF# mine'));
});

test('sync refuses to overwrite a skill file that is not UTF-8', async (t) => {
  const { home, cli } = fixture(t);
  const config = path.join(home, 'config.json');
  const data = JSON.parse(fs.readFileSync(config, 'utf8'));
  fs.writeFileSync(config, JSON.stringify({ ...data, targets: [{ name: 'claude' }] }));
  assert.equal((await cli('sync')).code, 0);
  const skill = path.join(home, '.claude', 'skills', 'skill-workflow', 'audit.md');
  const latin = Buffer.from('caf\xe9\n', 'latin1');
  fs.writeFileSync(skill, latin);
  const { code, text } = await cli('sync');
  assert.equal(code, 1);
  assert.match(text, /audit\.md is not UTF-8/);
  assert.ok(fs.readFileSync(skill).equals(latin));
});
