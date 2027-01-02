import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { listSnapshots } from '../src/backup.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

/** A scripted stand-in for the terminal: each prompt consumes the next answer; null means the user cancelled. */
function fakeUi(answers) {
  const queue = [...answers];
  const seen = [];
  const next = (kind, opts) => {
    seen.push({ kind, message: opts?.message, options: opts?.options?.map((o) => o.value), placeholder: opts?.placeholder, validate: opts?.validate });
    if (!queue.length) throw new Error(`unexpected prompt: ${kind} "${opts?.message}"`);
    const answer = queue.shift();
    // A function answers after changing something while the prompt is open.
    return typeof answer === 'function' ? answer() : answer;
  };
  const shown = [];
  return {
    seen, shown, left: () => queue.length,
    intro: (t) => seen.push({ kind: 'intro', message: t }),
    outro: (t) => seen.push({ kind: 'outro', message: t }),
    select: async (o) => next('select', o),
    confirm: async (o) => next('confirm', o),
    text: async (o) => next('text', o),
    show: (title, text, isError) => shown.push({ title, text, isError: Boolean(isError) }),
  };
}

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-tui-'));
  const data = path.join(root, 'data');
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: data };
  const out = [];
  const run = (args, io = {}) => main(args, {
    env, home: root, platform: 'linux', log: (m) => out.push(m), version: '0.1.0',
    fetchLatest: async () => 'v0.1.0', run: () => 'unison version 2.54.0\n', ...io,
  });
  const menu = (answers, io = {}) => { const ui = fakeUi(answers); return run([], { interactive: true, ui, ...io }).then((code) => ({ code, ui })); };
  const mk = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  const texts = (ui) => ui.shown.map((s) => s.text).join('\n');
  return { root, data, out, run, menu, mk, texts, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('without a terminal, no arguments still prints the help and exits 1', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run([], { interactive: false, ui: fakeUi([]) }), 1);
    assert.ok(s.out.some((l) => /Usage/.test(l)));
  } finally { s.rm(); }
});

test('with a terminal, the menu opens and Exit ends it with code 0', async () => {
  const s = sandbox();
  try {
    const { code, ui } = await s.menu(['exit']);
    assert.equal(code, 0);
    assert.equal(ui.seen[0].kind, 'intro');
    const menuPrompt = ui.seen.find((p) => p.kind === 'select');
    assert.deepEqual(menuPrompt.options, ['install', 'sync', 'upgrade', 'doctor', 'backups', 'config', 'projects', 'design', 'html', 'skills', 'uninstall', 'exit']);
    assert.ok(ui.seen.some((p) => p.kind === 'outro'));
  } finally { s.rm(); }
});

test('cancelling the main menu exits cleanly', async () => {
  const s = sandbox();
  try {
    const { code } = await s.menu([null]);
    assert.equal(code, 0);
  } finally { s.rm(); }
});

test('install from the menu writes the config and the block (first time: it asks for the target)', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    const { code, ui } = await s.menu(['install', 'u@h', 'gh', '/x/unison', '/home/hubuser', 'file', f, 'exit']);
    assert.equal(code, 0);
    const cfg = JSON.parse(fs.readFileSync(path.join(s.data, 'config.json'), 'utf8'));
    assert.deepEqual(cfg.values, { host: 'u@h', ghUser: 'gh', unisonRemote: '/x/unison', hubHome: '/home/hubuser' });
    assert.ok(fs.readFileSync(f, 'utf8').includes('fudou-ryouho-workflow:sync-bare'));
    assert.ok(ui.shown.some((x) => !x.isError && /updated:/.test(x.text)));
  } finally { s.rm(); }
});

test('install from the menu shows validation errors and writes nothing', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    const { ui } = await s.menu(['install', 'u@h', 'gh', 'C:/Program Files/Git/x', '/home/hubuser', 'file', f, 'exit']);
    assert.ok(ui.shown.some((x) => x.isError && /POSIX/.test(x.text)));
    assert.ok(!fs.existsSync(path.join(s.data, 'config.json')));
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n');
  } finally { s.rm(); }
});

test('sync: preview changes nothing, apply writes', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    fs.writeFileSync(f, '# mine\n');
    let r = await s.menu(['sync', 'preview', 'exit']);
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n');
    assert.ok(/would be updated/.test(s.texts(r.ui)));
    r = await s.menu(['sync', 'apply', 'exit']);
    assert.ok(fs.readFileSync(f, 'utf8').includes('fudou-ryouho-workflow:sync-bare'));
  } finally { s.rm(); }
});

test('upgrade check from the menu shows the result', async () => {
  const s = sandbox();
  try {
    const { ui } = await s.menu(['upgrade', 'check', 'exit'], { fetchLatest: async () => 'v0.2.0' });
    assert.ok(/update available: 0\.2\.0/.test(s.texts(ui)));
  } finally { s.rm(); }
});

test('restore from the menu: preview, then confirm applies; declining leaves the file alone', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const withBlock = fs.readFileSync(f, 'utf8');
    await s.run(['config', 'set', 'host', 'n@h']);
    await s.run(['sync']);
    const newest = fs.readFileSync(f, 'utf8');
    const id = listSnapshots(s.data)[0].id;
    let r = await s.menu(['backups', 'restore', id, false, 'exit']);
    assert.equal(fs.readFileSync(f, 'utf8'), newest);
    assert.ok(/would be restored/.test(s.texts(r.ui)));
    r = await s.menu(['backups', 'restore', id, true, 'exit']);
    assert.equal(fs.readFileSync(f, 'utf8'), withBlock);
    assert.ok(/restored:/.test(s.texts(r.ui)));
  } finally { s.rm(); }
});

test('backups list from the menu, and a friendly message when there are none', async () => {
  const s = sandbox();
  try {
    let r = await s.menu(['backups', 'list', 'exit']);
    assert.ok(/No backups/.test(s.texts(r.ui)));
    r = await s.menu(['backups', 'restore', 'exit']);
    assert.ok(/No backups/.test(s.texts(r.ui)));
  } finally { s.rm(); }
});

test('configuration from the menu: show, set (valid and invalid) and targets', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    let r = await s.menu(['config', 'show', 'exit']);
    assert.ok(/"host": "u@h"/.test(s.texts(r.ui)));
    r = await s.menu(['config', 'set', 'host', 'n@h', 'exit']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'config.json'), 'utf8')).values.host, 'n@h');
    r = await s.menu(['config', 'set', 'backupKeep', '0', 'exit']);
    assert.ok(r.ui.shown.some((x) => x.isError && /backupKeep/.test(x.text)));
    r = await s.menu(['config', 'targets', 'list', 'exit']);
    assert.ok(s.texts(r.ui).includes(path.resolve(f)));
    const g = path.join(s.root, 'g.md');
    r = await s.menu(['config', 'targets', 'add', 'file', g, 'exit']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'config.json'), 'utf8')).targets.length, 2);
    r = await s.menu(['config', 'targets', 'remove', path.resolve(g), 'exit']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'config.json'), 'utf8')).targets.length, 1);
  } finally { s.rm(); }
});

test('uninstall from the menu: needs confirmation, purge defaults to no', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    let r = await s.menu(['uninstall', false, 'exit']);
    assert.ok(fs.readFileSync(f, 'utf8').includes('fudou-ryouho-workflow'), 'declined: untouched');
    r = await s.menu(['uninstall', true, false, 'exit']);
    assert.equal(fs.readFileSync(f, 'utf8'), '# mine\n');
    assert.ok(fs.existsSync(path.join(s.data, 'config.json')), 'no purge');
    const purgePrompt = r.ui.seen.filter((p) => p.kind === 'confirm').at(-1);
    assert.match(purgePrompt.message, /cannot be undone/i);
    await s.run(['sync']);
    r = await s.menu(['uninstall', true, true, 'exit']);
    assert.ok(!fs.existsSync(path.join(s.data, 'config.json')), 'purged');
  } finally { s.rm(); }
});

test('cancelling inside an action returns to the menu without writing', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const before = fs.readFileSync(f, 'utf8');
    const { code, ui } = await s.menu(['sync', null, 'uninstall', null, 'config', null, 'backups', null, 'upgrade', null, 'install', null, 'exit']);
    assert.equal(code, 0);
    assert.equal(ui.left(), 0, 'every scripted answer consumed, menu came back each time');
    assert.equal(fs.readFileSync(f, 'utf8'), before);
  } finally { s.rm(); }
});

test('actions that need a config explain how to get one instead of crashing', async () => {
  const s = sandbox();
  try {
    const { code, ui } = await s.menu(['sync', 'apply', 'config', 'show', 'exit']);
    assert.equal(code, 0);
    assert.ok(ui.shown.filter((x) => x.isError).every((x) => /install/.test(x.text)));
    assert.ok(ui.shown.filter((x) => x.isError).length >= 2);
  } finally { s.rm(); }
});

test('the install prompts guide the user: examples inside the field and clear, short validation messages', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    const { ui } = await s.menu(['install', 'u@h', 'gh', '/x/unison', '/home/hubuser', 'file', f, 'exit']);
    const texts = ui.seen.filter((p) => p.kind === 'text');
    const by = (re) => texts.find((p) => re.test(p.message));
    const unison = by(/Unison/);
    const hubHome = by(/Home directory/);
    const host = by(/SSH address/);
    assert.ok(unison.placeholder && unison.placeholder.startsWith('/'));
    assert.ok(hubHome.placeholder && hubHome.placeholder.startsWith('/'));
    assert.ok(host.placeholder.includes('@'));
    for (const prompt of [unison, hubHome]) {
      assert.equal(prompt.validate('/home/user/x'), undefined);
      assert.equal(prompt.validate('~/x'), undefined);
      for (const bad of ['test/repos', 'C:/Program Files/Git/x', '', '   ']) {
        const msg = prompt.validate(bad);
        assert.match(msg, /starting with "\/"/);
        assert.match(msg, /Example: \//);
        assert.doesNotMatch(msg, /Git Bash|MSYS|flag/i, 'no command-line jargon inside the menu');
      }
    }
    assert.match(host.validate(''), /Required/);
    assert.equal(host.validate('u@h'), undefined);
  } finally { s.rm(); }
});

test('the config "change a value" prompt uses the same friendly validation', async () => {
  const s = sandbox();
  try {
    const f = s.mk('R.md', '# mine\n');
    await s.run(['install', '--file', f, ...vals]);
    const { ui } = await s.menu(['config', 'set', 'hubHome', '/home/other', 'config', 'set', 'backupKeep', '5', 'exit']);
    const prompts = ui.seen.filter((p) => p.kind === 'text');
    assert.match(prompts[0].validate('relative'), /starting with "\/"/);
    assert.doesNotMatch(prompts[0].validate('relative'), /Git Bash|MSYS|flag/i);
    assert.equal(prompts[1].validate('0'), 'Enter a whole number, 1 or more.');
    assert.equal(prompts[1].validate('5'), undefined);
  } finally { s.rm(); }
});

test('Projects menu delegates listing to the registry without requiring installation', async () => {
  const s = sandbox();
  try {
    const { code, ui } = await s.menu(['projects', 'list', 'back', 'exit']);
    assert.equal(code, 0);
    assert.equal(ui.shown[0].text, 'No projects found.');
    assert.equal(ui.shown[0].isError, false);
  } finally { s.rm(); }
});

test('Projects discovery declines without creating a registry', async () => {
  const s = sandbox();
  try {
    const { ui } = await s.menu(['projects', 'discover', s.root, false, 'back', 'exit']);
    assert.equal(ui.shown[0].title, 'Candidates');
    assert.equal(ui.shown[0].isError, false);
    assert.equal(ui.seen.some(prompt => prompt.kind === 'confirm'), true);
    assert.equal(fs.existsSync(path.join(s.data, 'projects.json')), false);
  } finally { s.rm(); }
});

function checkout(s) {
  const folder = path.join(s.root, 'study');
  execFileSync('git', ['init', '-q', '-b', 'main', folder]);
  execFileSync('git', ['-C', folder, 'remote', 'add', 'origin', 'u@h:projects/study/study.git']);
  return fs.realpathSync.native(folder);
}

test('Projects keeps the current checkout through status errors, channel changes and cancellation', async t => {
  const s = sandbox();
  const folder = checkout(s);
  const previous = process.cwd();
  process.chdir(folder);
  t.after(() => { process.chdir(previous); s.rm(); });
  s.mk('data/projects.json', '{invalid');
  const { ui, code } = await s.menu(['projects', 'current', 'status', 'git', 'unison', null, null, null, 'exit']);
  assert.equal(code, 0);
  assert.equal(ui.left(), 0);
  assert.equal(ui.seen[1].message, 'What do you want to do?');
  assert.equal(ui.seen.filter(p => p.message.endsWith('/ Workflow status')).length, 3);
  assert.equal(ui.seen.filter(p => p.message.includes(folder)).length, 2);
  assert.equal(ui.shown.length, 2);
  assert.match(ui.shown[0].text, /status git/);
  assert.match(ui.shown[1].text, /status unison/);
  assert.equal(fs.readFileSync(path.join(s.data, 'projects.json'), 'utf8'), '{invalid');
});

test('Projects refreshes registration in place and can reopen by registered path', async t => {
  const s = sandbox();
  t.after(s.rm);
  const folder = checkout(s);
  const { ui, code } = await s.menu(['projects', 'path', folder, 'add', 'disable', 'enable',
    'change', 'list', folder, 'show', 'back', 'back', 'back', 'exit']);
  assert.equal(code, 0);
  assert.equal(ui.left(), 0);
  const screens = ui.seen.filter(p => p.message.includes(folder));
  assert.deepEqual(screens.map(p => p.options.includes('disable')), [false, true, false, true, true, true]);
  assert.ok(screens[0].options.includes('add'));
  assert.ok(screens[2].options.includes('enable'));
  assert.equal(ui.shown.some(p => p.isError), false);
  assert.match(ui.shown.at(-1).text, /study/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'projects.json'))).projects[0].enabled, true);
});

test('opening a checkout is local and successful status checks stay in the same menu', async t => {
  const s = sandbox();
  t.after(s.rm);
  const folder = checkout(s);
  s.mk('data/config.json', JSON.stringify({ values: {
    host: 'u@h', hubHome: '~', unisonRemote: '/bin/unison',
  }, targets: [] }));
  let calls = 0;
  const io = { statusSSH: () => { calls++; return 'missing'; } };
  await s.menu(['projects', 'path', folder, 'status', 'back', 'back', 'back', 'exit'], io);
  assert.equal(calls, 0);
  const { ui } = await s.menu(['projects', 'path', folder, 'status', 'git', 'all',
    'back', 'back', 'back', 'exit'], io);
  assert.equal(calls, 2);
  assert.match(ui.shown[0].text, /Branch: main/);
  assert.match(ui.shown[1].text, /Unison/);
  assert.equal(fs.existsSync(path.join(s.data, 'projects.json')), false);
});

test('Engram identity is a doctor scope: the project menu offers it, workflow status does not', async t => {
  const s = sandbox();
  const folder = checkout(s);
  const previous = process.cwd();
  process.chdir(folder);
  t.after(() => { process.chdir(previous); s.rm(); });
  const { ui, code } = await s.menu(['projects', 'current', 'status', null, 'engram', null, null, 'exit']);
  assert.equal(code, 0);
  assert.equal(ui.left(), 0);
  const status = ui.seen.find(p => p.message.endsWith('/ Workflow status'));
  assert.deepEqual(status.options, ['all', 'git', 'unison', 'back']);
  const project = ui.seen.find(p => p.message.includes(folder) && p.options.includes('status'));
  assert.ok(project.options.includes('engram'), project.options.join(','));
  assert.match(ui.shown.at(-1).text, /Engram: not configured/);
});

test('the Doctor menu can check one registered project or all of them', async t => {
  const s = sandbox();
  const folder = checkout(s);
  t.after(() => s.rm());
  s.mk('data/projects.json', JSON.stringify({ roots: [], projects: [{ name: 'study', path: folder, enabled: true }] }));
  const { ui, code } = await s.menu(['doctor', 'project', folder, 'projects', 'back', 'exit']);
  assert.equal(code, 0);
  assert.equal(ui.left(), 0);
  const doctor = ui.seen.find(p => p.message === 'Doctor — Engram');
  assert.deepEqual(doctor.options, ['fix', 'remote', 'project', 'projects', 'again', 'back']);
  const chooser = ui.seen.find(p => p.message === 'Registered projects');
  assert.deepEqual(chooser.options, [folder, 'back']);
});

test('the project menu previews push and publish, runs them only when confirmed and hides them when disabled', async t => {
  const s = sandbox();
  t.after(s.rm);
  const folder = path.join(s.root, 'study');
  const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();
  fs.mkdirSync(folder);
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid', 'commit', '-qm', 'base', '--allow-empty');
  git('remote', 'add', 'origin', 'u@h:projects/study/study.git');
  fs.writeFileSync(path.join(folder, 'notes.md'), 'x');
  s.mk('data/config.json', JSON.stringify({ values: { host: 'u@h', hubHome: '~' }, targets: [] }));
  const commit = git('rev-parse', 'HEAD');
  const calls = [];
  const io = {
    flowPush: () => { calls.push('push'); },
    flowSSH: () => { calls.push('ssh'); return commit + '\n' + commit + '\n'; },
  };
  const leave = ['back', 'back', 'exit'];

  let { ui } = await s.menu(['projects', 'path', folder, 'publish', false, ...leave], io);
  assert.equal(ui.left(), 0);
  assert.deepEqual(calls, []);
  const preview = ui.shown.at(-1).text;
  assert.match(preview, new RegExp('Branch: main @ ' + commit.slice(0, 7)));
  assert.match(preview, /not committed.*notes\.md/i);
  assert.match(preview, /hub → GitHub/);
  assert.match(preview, /u@h:projects\/study\/study\.git/);
  assert.equal(ui.seen.find(p => p.kind === 'confirm').message, 'Publish main to GitHub?');
  assert.doesNotMatch(preview, /set -eu|GIT_SSH_COMMAND/);

  ({ ui } = await s.menu(['projects', 'path', folder, 'push', true, ...leave], io));
  assert.deepEqual(calls, ['push']);
  assert.match(ui.shown.at(-1).text, /Hub: pushed/);

  calls.length = 0;
  ({ ui } = await s.menu(['projects', 'path', folder, 'publish', true, ...leave], io));
  assert.deepEqual(calls, ['push', 'ssh']);
  assert.match(ui.shown.at(-1).text, /GitHub: published/);

  // Whatever changes while the question is open, nothing else is sent.
  const identity = ['-c', 'user.name=Lab', '-c', 'user.email=lab@example.invalid'];
  for (const change of [
    () => git(...identity, 'commit', '-qm', 'late', '--allow-empty'),
    () => git('switch', '-qc', 'other'),
    () => git('remote', 'set-url', 'origin', 'u@h:projects/zzz/zzz.git'),
  ]) {
    calls.length = 0;
    ({ ui } = await s.menu(['projects', 'path', folder, 'publish', () => { change(); return true; }, ...leave], io));
    assert.deepEqual(calls, []);
    assert.equal(ui.shown.at(-1).isError, true);
    assert.match(ui.shown.at(-1).text, /changed since the preview/i);
  }
  git('remote', 'set-url', 'origin', 'u@h:projects/study/study.git');

  calls.length = 0;
  ({ ui } = await s.menu(['projects', 'path', folder, 'pull', false, ...leave], io));
  assert.deepEqual(calls, []);
  assert.match(ui.seen.find(p => p.kind === 'confirm').message, /^Pull the default branch/);
  assert.doesNotMatch(ui.shown.at(-1).text, /Not committed/);

  calls.length = 0;
  ({ ui } = await s.menu(['projects', 'path', folder, 'add', 'disable', ...leave], io));
  const screens = ui.seen.filter(p => p.options?.includes('status') && p.options.includes('engram'));
  assert.deepEqual(screens.map(p => ['push', 'publish', 'pull'].every(o => p.options.includes(o))),
    [true, true, false]);

  // A refusal is shown as a message, not as JSON, and asks for no confirmation.
  git('remote', 'set-url', 'origin', 'other@host:x.git');
  s.mk('data/projects.json', JSON.stringify({ projects: [], roots: [] }));
  ({ ui } = await s.menu(['projects', 'path', folder, 'push', ...leave], io));
  assert.equal(ui.left(), 0);
  assert.equal(ui.shown.at(-1).isError, true);
  assert.match(ui.shown.at(-1).text, /^Expected origin to point to the configured hub/);
  assert.deepEqual(calls, []);
});
