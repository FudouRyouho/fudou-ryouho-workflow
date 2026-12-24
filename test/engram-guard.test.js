import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { inspectGuard, applyGuard } from '../src/engram-guard.js';
import { listSnapshots } from '../src/backup.js';
import { failOn } from './support/fail-on.js';

const remote = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' };

function fixture(t, { platform = 'win32', engram = remote } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw guard '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(path.join(home, 'config.json'),
    JSON.stringify({ values: { host: 'user@host', hubHome: '/home/user' }, targets: [], engram }));
  for (const dir of ['.claude', '.codex', '.engram']) fs.mkdirSync(path.join(home, dir));
  const settings = path.join(home, '.claude', 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ model: 'x', env: { KEEP: '1' }, permissions: { deny: ['Read(.env)'] } }));
  const rules = path.join(home, '.claude', 'CLAUDE.md');
  fs.writeFileSync(rules, '# Mine\n');
  // Stands in for PowerShell: the user environment variable is never the real one.
  const user = {};
  const run = (command, args, options) => {
    if (command !== 'powershell') return { status: 1, stdout: '' };
    const script = args.at(-1);
    if (script.includes('SetEnvironmentVariable')) user.value = options.env.FRW_VALUE || undefined;
    return { status: 0, stdout: user.value ?? '' };
  };
  const cli = async (argv, answers = []) => {
    const logs = [];
    const code = await main(argv, { home, platform, run, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' },
      log: (s) => logs.push(s), ask: async () => answers.shift(), interactive: false });
    return { code, text: logs.join('\n') };
  };
  return { home, settings, rules, user, run, cli };
}

// Adds a rules target, so uninstall has something of its own to remove.
function withTarget(home, file) {
  const config = path.join(home, 'config.json');
  const data = JSON.parse(fs.readFileSync(config, 'utf8'));
  Object.assign(data.values, { ghUser: 'g', unisonRemote: '/u' });
  fs.writeFileSync(config, JSON.stringify({ ...data, targets: [{ file }] }));
  return file;
}

test('doctor reports the open local store and writes nothing', async (t) => {
  const { home, settings, rules, user, cli } = fixture(t);
  const before = [fs.readFileSync(settings, 'utf8'), fs.readFileSync(rules, 'utf8')];
  const { code, text } = await cli(['doctor', 'engram']);
  assert.equal(code, 0, text);
  assert.match(text, /local-store: issue — .*can write/);
  assert.match(text, /guard: issue — Missing: .*ENGRAM_DATA_DIR.*deny rules.*Claude rules.*Codex rules/);
  assert.deepEqual([fs.readFileSync(settings, 'utf8'), fs.readFileSync(rules, 'utf8')], before);
  assert.equal(user.value, undefined);
  assert.equal(fs.existsSync(path.join(home, 'engram-local-disabled.txt')), false);
});

test('--fix installs the guard once, keeping the rest of the files; uninstall removes it', async (t) => {
  const { home, settings, rules, user, cli } = fixture(t);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'no']);
  assert.equal(user.value, undefined);

  const fixed = await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  assert.equal(fixed.code, 0, fixed.text);
  const blocker = path.join(home, 'engram-local-disabled.txt');
  assert.equal(user.value, blocker);
  assert.ok(fs.statSync(blocker).isFile());
  const data = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.deepEqual({ model: data.model, keep: data.env.KEEP, dir: data.env.ENGRAM_DATA_DIR }, { model: 'x', keep: '1', dir: blocker });
  for (const rule of ['Read(.env)', 'Bash(engram save:*)', 'PowerShell(engram search:*)']) assert.ok(data.permissions.deny.includes(rule), rule);
  assert.match(fs.readFileSync(rules, 'utf8'), /^# Mine\n[\s\S]*fudou-ryouho-workflow:engram-remote[\s\S]*engram save <file>/);
  assert.match(fs.readFileSync(path.join(home, '.codex', 'AGENTS.md'), 'utf8'), /fudou-ryouho-workflow:engram-remote/);

  const again = await cli(['doctor', 'engram', '--fix']);
  assert.match(again.text, /guard: ok/);
  assert.match(again.text, /local-store: ok/);

  const removed = await cli(['uninstall']);
  assert.equal(removed.code, 0, removed.text);
  assert.equal(user.value, undefined);
  assert.equal(fs.existsSync(blocker), false);
  const after = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.deepEqual(after.permissions.deny, ['Read(.env)']);
  assert.deepEqual(after.env, { KEEP: '1' });
  assert.equal(fs.readFileSync(rules, 'utf8'), '# Mine\n');
});

test('doctor reports a local store written after the block', async (t) => {
  const { home, cli } = fixture(t);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const db = path.join(home, '.engram', 'engram.db');
  fs.writeFileSync(db, 'x');
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(db, later, later);
  assert.match((await cli(['doctor', 'engram'])).text, /local-store: issue — .*written after the block/);
});

test('outside Windows the export line is printed instead of setting a variable', async (t) => {
  const { home, user, cli } = fixture(t, { platform: 'linux' });
  const { text } = await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  assert.ok(text.includes('export ENGRAM_DATA_DIR="' + path.join(home, 'engram-local-disabled.txt') + '"'), text);
  assert.equal(user.value, undefined);
});

test('engram save refuses bad arguments and oversized files before any connection', async (t) => {
  const { home, cli } = fixture(t);
  const file = path.join(home, 'big.md');
  fs.writeFileSync(file, 'a'.repeat(50001));
  assert.match((await cli(['engram', 'save', file])).text, /Usage: .*engram save <file> --title/);
  const big = await cli(['engram', 'save', file, '--title', 't']);
  assert.equal(big.code, 1);
  assert.match(big.text, /50000/);
});

test('engram save sends the file to the project of the checkout and requires confirmation', async (t) => {
  const { home } = fixture(t);
  const file = path.join(home, 'doc.md');
  fs.writeFileSync(file, '# Doc\n"quotes" $(not run)\n');
  const calls = [];
  let answer = { id: 7, project: 'demo' };
  const save = async () => {
    const logs = [];
    const code = await main(['engram', 'save', file, '--title', 'My "doc"', '--topic', 'odd/demo/tasks'], {
      home, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' }, log: (s) => logs.push(s), interactive: false,
      identity: () => 'demo', callRemote: async (...args) => { calls.push(args); return answer; },
    });
    return { code, text: logs.join('\n') };
  };
  assert.deepEqual(await save(), { code: 0, text: 'Saved to the hub: #7 "My "doc"" in demo' });
  const [ssh, tool, params] = calls[0];
  assert.match(ssh.at(-1), /mcp --tools=agent --project demo$/);
  assert.equal(tool, 'mem_save');
  assert.deepEqual(params, { title: 'My "doc"', topic_key: 'odd/demo/tasks', content: '# Doc\n"quotes" $(not run)\n', capture_prompt: false });
  answer = { id: 8, project: 'other' };
  const refused = await save();
  assert.equal(refused.code, 1);
  assert.match(refused.text, /did not confirm/);
});

test('uninstall removes only what --fix added', async (t) => {
  const { home, settings, rules, user, cli } = fixture(t);
  const blocker = path.join(home, 'engram-local-disabled.txt');
  fs.writeFileSync(blocker, 'MY OWN NOTE');
  user.value = blocker;
  fs.writeFileSync(settings, JSON.stringify({ permissions: { deny: ['Bash(engram save:*)'] } }, null, 2).replace(/\n/g, '\r\n'));
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  assert.match(fs.readFileSync(settings, 'utf8'), /\r\n/);
  await cli(['uninstall']);
  assert.equal(fs.readFileSync(blocker, 'utf8'), 'MY OWN NOTE');
  assert.equal(user.value, blocker);
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), { permissions: { deny: ['Bash(engram save:*)'] } });
  assert.equal(fs.existsSync(path.join(home, '.codex', 'AGENTS.md')), false);
});

test('uninstall removes the block even when the rules section is gone', async (t) => {
  const { home, settings, rules, user, cli } = fixture(t);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  fs.writeFileSync(rules, '# Mine\n');
  fs.rmSync(path.join(home, '.codex', 'AGENTS.md'));
  assert.equal((await cli(['uninstall'])).code, 0);
  assert.equal(user.value, undefined);
  assert.equal(fs.existsSync(path.join(home, 'engram-local-disabled.txt')), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), { model: 'x', env: { KEEP: '1' }, permissions: { deny: ['Read(.env)'] } });
});

test('--fix says what is still pending and how to undo it', async (t) => {
  const { cli } = fixture(t, { platform: 'linux' });
  const { text } = await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  assert.match(text, /guard: installed, still pending: .*export ENGRAM_DATA_DIR/);
  assert.match(text, /undo it with "uninstall", not "restore"/);
});

test('engram save measures bytes and refuses binary or truncated content', async (t) => {
  const { home } = fixture(t);
  const file = path.join(home, 'doc.md');
  const save = async (content, answer = { id: 1, project: 'demo' }) => {
    fs.writeFileSync(file, content);
    const logs = [];
    let sent;
    const code = await main(['engram', 'save', file, '--title', 't'], {
      home, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' }, log: (s) => logs.push(s), interactive: false,
      identity: () => 'demo', callRemote: async (...args) => { sent = args[2].content; return answer; },
    });
    return { code, sent, text: logs.join('\n') };
  };
  assert.match((await save('é'.repeat(25001))).text, /50002 bytes/);
  assert.match((await save(Buffer.from([0xff, 0xfe, 0x00]))).text, /UTF-8 text/);
  assert.equal((await save('\uFEFFhi')).sent, 'hi');
  assert.match((await save('hi', { id: 1, project: 'demo', truncation: { truncated: true } })).text, /truncated/);
});

test('--fix asks what to repair and lists the valid choices on a wrong one', async (t) => {
  const { home, user } = fixture(t);
  const asked = [];
  const logs = [];
  const code = await main(['doctor', 'engram', '--fix'], { home, platform: 'win32', run: () => ({ status: 0, stdout: '' }),
    env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' }, interactive: false, log: (s) => logs.push(s),
    ask: async (question) => { asked.push(question); return 'claude'; } });
  assert.equal(code, 1);
  assert.match(asked[0], /^Repair \(guard\), comma separated; blank cancels: $/);
  assert.match(logs.join('\n'), /Select only listed items, once each: guard\./);
  assert.equal(user.value, undefined);
});

test('uninstall of named targets keeps the block; --purge removes it', async (t) => {
  const { home, rules, user, cli } = fixture(t);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const blocker = path.join(home, 'engram-local-disabled.txt');
  for (const argv of [['uninstall', '--file', rules], ['uninstall', '--target', 'claude']]) {
    assert.equal((await cli(argv)).code, 0);
    assert.equal(user.value, blocker);
    assert.match(fs.readFileSync(rules, 'utf8'), /engram-remote/);
  }
  await cli(['uninstall', '--purge', '--file', rules]);
  assert.equal(user.value, undefined);
  assert.equal(fs.existsSync(blocker), false);
});

test('a reverted fix leaves no record behind', (t) => {
  const { home, user, run } = fixture(t);
  const context = { home, dir: home, env: {}, platform: 'win32', run };
  applyGuard(inspectGuard(context)[1], context)();
  assert.equal(user.value, undefined);
  assert.equal(fs.existsSync(path.join(home, 'engram-guard.json')), false);
});

test('a user variable that cannot be read stops --fix and uninstall before any change', async (t) => {
  const { home, settings, rules, user, run } = fixture(t);
  withTarget(home, rules);
  let readable = true;
  const flaky = (command, args, options) => (readable || args.at(-1).includes('SetEnvironmentVariable')
    ? run(command, args, options) : { status: 1, stdout: '' });
  const cli = async (argv, answers = []) => {
    const logs = [];
    const code = await main(argv, { home, platform: 'win32', run: flaky, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' },
      log: (s) => logs.push(s), ask: async () => answers.shift(), interactive: false });
    return { code, text: logs.join('\n') };
  };
  assert.equal((await cli(['sync'])).code, 0);
  user.value = 'D:\\my\\engram';
  readable = false;
  const before = fs.readFileSync(settings, 'utf8');
  const fix = await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  assert.match(fix.text, /guard: unknown .*Cannot read the user variable/);
  assert.equal(user.value, 'D:\\my\\engram');
  assert.equal(fs.readFileSync(settings, 'utf8'), before);

  readable = true;
  user.value = undefined;
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const installed = [user.value, fs.readFileSync(rules, 'utf8'), fs.readFileSync(settings, 'utf8')];
  readable = false;
  const removed = await cli(['uninstall']);
  assert.equal(removed.code, 1);
  assert.match(removed.text, /Cannot read the user variable/);
  assert.deepEqual([user.value, fs.readFileSync(rules, 'utf8'), fs.readFileSync(settings, 'utf8')], installed);
  assert.ok(fs.existsSync(path.join(home, 'engram-local-disabled.txt')));
  assert.ok(fs.existsSync(path.join(home, 'engram-guard.json')));
});

test('uninstall names a file it cannot safely edit and keeps the block', async (t) => {
  const { home, rules, user, cli } = fixture(t);
  const target = withTarget(home, path.join(home, 'notes.md'));
  assert.equal((await cli(['sync'])).code, 0);
  const synced = fs.readFileSync(target, 'utf8');
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  fs.linkSync(rules, rules + '.hard');
  const { code, text } = await cli(['uninstall']);
  assert.equal(code, 1);
  assert.match(text, /Cannot safely edit: .*CLAUDE\.md/);
  assert.ok(user.value);
  assert.ok(fs.existsSync(path.join(home, 'engram-guard.json')));
  assert.equal(fs.readFileSync(target, 'utf8'), synced);
});

test('uninstall takes one snapshot, and restore returns every file it changed', async (t) => {
  const { home, settings, rules, cli } = fixture(t);
  withTarget(home, rules);
  const config = path.join(home, 'config.json');
  const data = JSON.parse(fs.readFileSync(config, 'utf8'));
  fs.writeFileSync(config, JSON.stringify({ ...data, backupKeep: 1 }));
  assert.equal((await cli(['sync'])).code, 0);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const files = [rules, settings, path.join(home, '.codex', 'AGENTS.md'),
    path.join(home, 'engram-local-disabled.txt'), path.join(home, 'engram-guard.json')];
  const before = files.map((file) => fs.readFileSync(file, 'utf8'));

  assert.equal((await cli(['uninstall'])).code, 0);
  assert.equal(fs.readdirSync(path.join(home, 'backups')).length, 1);
  assert.equal((await cli(['restore', '--latest'])).code, 0);

  assert.deepEqual(files.map((file) => fs.readFileSync(file, 'utf8')), before);
});

test('uninstall stopped while removing the block says what restore does not undo', async (t) => {
  const { home, rules, user, cli } = fixture(t);
  const target = withTarget(home, path.join(home, 'notes.md'));
  assert.equal((await cli(['sync'])).code, 0);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const blocker = user.value;
  failOn(t, 'rmSync', path.basename(blocker));
  const { code, text } = await cli(['uninstall']);
  assert.equal(code, 1, text);
  const lines = text.split('\n');
  for (const line of [`  removed: ${target}`, `  removed: ${rules}`, '  variable: user variable ENGRAM_DATA_DIR',
    'Not changed:', `  ${blocker}`, '"restore" does not put back the user variable ENGRAM_DATA_DIR.',
    `Undo with: fudou-ryouho-workflow restore ${listSnapshots(home)[0].id}`]) {
    assert.ok(lines.includes(line), `missing "${line}" in:\n${text}`);
  }
});

test('a user variable that stops being readable after writing does not claim nothing changed', async (t) => {
  const { home, user, run } = fixture(t);
  const target = withTarget(home, path.join(home, 'notes.md'));
  let readable = () => true;
  const flaky = (command, args, options) => (args.at(-1).includes('SetEnvironmentVariable') || readable()
    ? run(command, args, options) : { status: 1, stdout: '' });
  const logs = [];
  const cli = (argv, answers = []) => main(argv, { home, platform: 'win32', run: flaky, env: { FUDOU_RYOUHO_WORKFLOW_HOME: home, PATH: '' },
    log: (s) => logs.push(s), ask: async () => answers.shift(), interactive: false });
  await cli(['sync']);
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  const installed = user.value;
  // Readable only while the rules block is still in the target: it fails once uninstall has written.
  readable = () => fs.readFileSync(target, 'utf8').includes('fudou-ryouho-workflow:');
  logs.length = 0;
  assert.equal(await cli(['uninstall']), 1, logs.join('\n'));
  assert.ok(logs.includes(`  removed: ${target}`), logs.join('\n'));
  assert.doesNotMatch(logs.join('\n'), /Nothing was changed/);
  assert.equal(user.value, installed);
});

test('uninstall reads a settings.json with a BOM and keeps it', async (t) => {
  const { home, settings, cli } = fixture(t);
  withTarget(home, path.join(home, 'rules.md'));
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  fs.writeFileSync(settings, '\uFEFF' + fs.readFileSync(settings, 'utf8'));
  const { code, text } = await cli(['uninstall']);
  assert.equal(code, 0, text);
  const after = fs.readFileSync(settings, 'utf8');
  assert.equal(after[0], '\uFEFF');
  assert.deepEqual(JSON.parse(after.slice(1)).permissions.deny, ['Read(.env)']);
});

test('uninstall names a broken settings.json and writes nothing', async (t) => {
  const { home, settings, rules, cli } = fixture(t);
  const target = withTarget(home, path.join(home, 'rules.md'));
  fs.writeFileSync(target, '<!-- fudou-ryouho-workflow:sync-bare -->\nx\n<!-- /fudou-ryouho-workflow:sync-bare -->\n');
  await cli(['doctor', 'engram', '--fix'], ['guard', 'yes']);
  fs.writeFileSync(settings, '{x');
  const before = [fs.readFileSync(target, 'utf8'), fs.readFileSync(rules, 'utf8')];
  const { code, text } = await cli(['uninstall']);
  assert.equal(code, 1, text);
  assert.ok(text.includes(settings), text);
  assert.deepEqual([fs.readFileSync(target, 'utf8'), fs.readFileSync(rules, 'utf8')], before);
});
