import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createAsker, main } from '../src/cli.js';
import { sandbox, vals } from './support/cli-sandbox.js';

const installed = async (s) => {
  s.write('a.md', '# a\n');
  assert.equal(await s.run(['install', '--file', s.file('a.md'), ...vals]), 0, s.text());
};

test('marker errors name the file', async (t) => {
  const s = sandbox(t);
  await installed(s);
  fs.appendFileSync(s.file('a.md'), '<!-- fudou-ryouho-workflow:sync-bare -->\n');
  for (const command of ['sync', 'uninstall']) {
    assert.equal(await s.run([command]), 1);
    assert.ok(s.text().includes(`${s.file('a.md')}: Duplicate markers`), s.text());
  }
});

test('input that ends at a prompt names the missing option', async (t) => {
  const s = sandbox(t);
  const input = new PassThrough();
  const output = new PassThrough().resume();
  const asker = createAsker(input, output);
  input.end('u@h\n');
  const out = [];
  const code = await main(['install', '--file', s.file('a.md')], {
    env: { FUDOU_RYOUHO_WORKFLOW_HOME: s.data }, home: s.root, platform: 'linux', log: (m) => out.push(m), ask: asker.ask, interactive: false,
  });
  asker.close();
  assert.equal(code, 1);
  assert.match(out.join('\n'), /Missing --gh-user/);
});

test('without git in the PATH the message says so', async (t) => {
  const s = sandbox(t);
  await installed(s);
  fs.mkdirSync(s.file('.git'));
  const saved = process.env.PATH;
  process.env.PATH = '';
  t.after(() => { process.env.PATH = saved; });
  for (const argv of [['status', '--path', s.root], ['project', 'add', s.root], ['flow', 'push', '--path', s.root]]) {
    assert.equal(await s.run(argv), 1, s.text());
    assert.match(s.text(), /git is not in the PATH/, argv.join(' '));
  }
});

test('doctor shows what a half set Engram config is missing', async (t) => {
  const s = sandbox(t);
  await installed(s);
  assert.equal(await s.run(['config', 'set', 'engram.mode', 'remote']), 0);
  assert.equal(await s.run(['doctor']), 0, s.text());
  assert.match(s.text(), /config set engram\.remoteBinary/);
});

test('a config with a BOM is read; an unreadable one is not called invalid JSON', async (t) => {
  const s = sandbox(t);
  await installed(s);
  s.write('data/config.json', `\uFEFF${s.read('data/config.json')}`);
  assert.equal(await s.run(['sync']), 0, s.text());
  fs.rmSync(s.file('data/config.json'));
  fs.mkdirSync(s.file('data/config.json'));
  assert.equal(await s.run(['sync']), 1);
  assert.match(s.text(), /Cannot read .*config\.json/);
  assert.doesNotMatch(s.text(), /delete/i);
});

test('a directory where a target file is read is named', async (t) => {
  const s = sandbox(t);
  await installed(s);
  fs.rmSync(s.file('a.md'));
  fs.mkdirSync(s.file('a.md'));
  for (const command of ['sync', 'uninstall']) {
    assert.equal(await s.run([command]), 1);
    assert.ok(s.text().includes(`${s.file('a.md')} is a directory`), s.text());
  }
});

test('a host with a port is refused when saved, and a hubHome with ~ is still accepted', async (t) => {
  const s = sandbox(t);
  await installed(s);
  assert.equal(await s.run(['config', 'set', 'host', 'u@h:22']), 1, s.text());
  assert.ok(s.text().includes('"host"'), s.text());
  for (const value of ['[::1]:22', 'u@[::1]:22']) assert.equal(await s.run(['config', 'set', 'host', value]), 1, s.text());
  assert.equal(await s.run(['config', 'set', 'host', 'u@[::1]']), 0, s.text());
  for (const value of ['~/x', '~']) assert.equal(await s.run(['config', 'set', 'hubHome', value]), 0, s.text());
  assert.equal(await s.run(['config', 'set', 'host', 'git@fe80::1']), 0, s.text());
  assert.equal(await s.run(['config', 'set', 'unisonRemote', '~/unison']), 0, s.text());
  const data = JSON.parse(s.read('data/config.json'));
  data.values.host = 'u@h:22';
  s.write('data/config.json', JSON.stringify(data));
  assert.equal(await s.run(['sync']), 0, s.text());
  data.values.host = 'u@h';
  data.engram = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://127.0.0.1:7437' };
  s.write('data/config.json', JSON.stringify(data));
  assert.equal(await s.run(['doctor', 'engram']), 1, s.text());
  assert.ok(s.text().includes('"hubHome" must be a full path for Engram'), s.text());
  const fresh = sandbox(t);
  assert.equal(await fresh.run(['install', '--file', fresh.file('a.md'), '--host', 'u@h:22', ...vals.slice(2)]), 1);
  assert.ok(fresh.text().includes('"host"'), fresh.text());
  assert.equal(fs.existsSync(path.join(fresh.data, 'config.json')), false);
});
