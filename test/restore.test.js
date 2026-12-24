import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { listSnapshots } from '../src/backup.js';

const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-rs-'));
  const data = path.join(root, 'data');
  const env = { FUDOU_RYOUHO_WORKFLOW_HOME: data };
  const out = [];
  const run = (args) => main(args, { env, home: root, platform: 'linux', log: (m) => out.push(m), ask: async () => { throw new Error('no prompt'); } });
  const cfgPath = path.join(data, 'config.json');
  const edit = (fn) => { const c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); fn(c); fs.writeFileSync(cfgPath, JSON.stringify(c)); };
  const mk = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  return { root, data, out, run, edit, mk, cfgPath, rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

/** A file with 3 states: original, rendered with u@h, rendered with n@h (snapshots: S1 holds original, S2 holds u@h). */
async function threeStates(s) {
  const a = s.mk('RULES.md', '# a\n');
  await s.run(['install', '--file', a, ...vals]);
  const rendered1 = fs.readFileSync(a, 'utf8');
  s.edit((c) => { c.values.host = 'n@h'; });
  await s.run(['sync']);
  return { a, rendered1, rendered2: fs.readFileSync(a, 'utf8') };
}

test('backup list: newest first with id, files and original paths; legacy dirs ignored; empty message', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['backup', 'list']), 0);
    assert.ok(s.out.some((l) => /No backups/.test(l)));
    const { a } = await threeStates(s);
    fs.mkdirSync(path.join(s.data, 'backups', '2020-01-01T00-00-00-000Z'));
    s.out.length = 0;
    assert.equal(await s.run(['backup', 'list']), 0);
    const ids = listSnapshots(s.data).map((x) => x.id);
    const text = s.out.join('\n');
    assert.ok(text.indexOf(ids[0]) < text.indexOf(ids[1]));
    assert.ok(text.includes(path.resolve(a)));
    assert.ok(!text.includes('2020-01-01'));
  } finally { s.rm(); }
});

test('restore --latest brings back the previous content and keeps a pre-restore snapshot', async () => {
  const s = sandbox();
  try {
    const { a, rendered1, rendered2 } = await threeStates(s);
    const before = listSnapshots(s.data).length;
    s.out.length = 0;
    assert.equal(await s.run(['restore', '--latest']), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), rendered1);
    assert.ok(s.out.some((l) => l.startsWith('restored:') && l.includes(path.resolve(a))));
    const snaps = listSnapshots(s.data);
    assert.equal(snaps.length, before + 1);
    // the restore is reversible: the pre-restore snapshot holds what was overwritten
    assert.equal(await s.run(['restore', snaps[0].id]), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), rendered2);
  } finally { s.rm(); }
});

test('restore <id> restores that snapshot', async () => {
  const s = sandbox();
  try {
    const { a } = await threeStates(s);
    const oldest = listSnapshots(s.data).at(-1).id;
    assert.equal(await s.run(['restore', oldest]), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), '# a\n');
  } finally { s.rm(); }
});

test('restore --dry-run writes nothing and creates no snapshot', async () => {
  const s = sandbox();
  try {
    const { a, rendered2 } = await threeStates(s);
    const before = listSnapshots(s.data).length;
    s.out.length = 0;
    assert.equal(await s.run(['restore', '--latest', '--dry-run']), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), rendered2);
    assert.equal(listSnapshots(s.data).length, before);
    assert.ok(s.out.some((l) => /would be restored/.test(l)));
  } finally { s.rm(); }
});

test('identical files are unchanged (no pre-restore snapshot); a deleted target is recreated', async () => {
  const s = sandbox();
  try {
    const { a, rendered1 } = await threeStates(s);
    await s.run(['restore', '--latest']);
    const count = listSnapshots(s.data).length;
    s.out.length = 0;
    const newest = listSnapshots(s.data)[0].id;
    // newest snapshot holds rendered2, current is rendered1; make current equal to rendered2 first
    const content = fs.readFileSync(path.join(s.data, 'backups', newest, listSnapshots(s.data)[0].manifest.files[0].backup), 'utf8');
    fs.writeFileSync(a, content);
    assert.equal(await s.run(['restore', newest]), 0);
    assert.ok(s.out.some((l) => l.startsWith('unchanged:')));
    assert.equal(listSnapshots(s.data).length, count);
    fs.rmSync(a);
    s.out.length = 0;
    assert.equal(await s.run(['restore', newest]), 0);
    assert.ok(s.out.some((l) => l.startsWith('recreated:')));
    assert.equal(fs.readFileSync(a, 'utf8'), content);
    assert.notEqual(content, rendered1);
  } finally { s.rm(); }
});

test('a multi-file snapshot is restored together', async () => {
  const s = sandbox();
  try {
    const a = s.mk('a/R.md', '# a\n');
    const b = s.mk('b/R.md', '# b\n');
    await s.run(['install', '--file', a, '--file', b, ...vals]);
    const id = listSnapshots(s.data)[0].id;
    assert.equal(await s.run(['restore', id]), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), '# a\n');
    assert.equal(fs.readFileSync(b, 'utf8'), '# b\n');
  } finally { s.rm(); }
});

test('a corrupt backup file refuses the whole restore and touches nothing', async () => {
  const s = sandbox();
  try {
    const { a, rendered2 } = await threeStates(s);
    const snap = listSnapshots(s.data)[0];
    fs.writeFileSync(path.join(s.data, 'backups', snap.id, snap.manifest.files[0].backup), 'tampered');
    assert.equal(await s.run(['restore', '--latest']), 1);
    assert.ok(s.out.some((l) => /checksum/.test(l)));
    assert.equal(fs.readFileSync(a, 'utf8'), rendered2);
  } finally { s.rm(); }
});

test('an unsafe manifest entry is refused', async () => {
  const s = sandbox();
  try {
    const { a, rendered2 } = await threeStates(s);
    const snap = listSnapshots(s.data)[0];
    const mf = path.join(s.data, 'backups', snap.id, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    m.files[0].backup = '../../config.json';
    fs.writeFileSync(mf, JSON.stringify(m));
    assert.equal(await s.run(['restore', '--latest']), 1);
    assert.ok(s.out.some((l) => /unsafe/i.test(l)));
    assert.equal(fs.readFileSync(a, 'utf8'), rendered2);
    m.files[0].backup = '1-RULES.md.bak';
    m.files[0].original = 'relative/path.md';
    fs.writeFileSync(mf, JSON.stringify(m));
    assert.equal(await s.run(['restore', '--latest']), 1);
  } finally { s.rm(); }
});

test('restore needs an id or --latest, and an unknown id points to backup list', async () => {
  const s = sandbox();
  try {
    await threeStates(s);
    assert.equal(await s.run(['restore']), 1);
    assert.ok(s.out.some((l) => /--latest/.test(l)));
    s.out.length = 0;
    assert.equal(await s.run(['restore', 'nope']), 1);
    assert.ok(s.out.some((l) => /backup list/.test(l)));
    s.out.length = 0;
    assert.equal(await s.run(['restore', '--latest', 'x']), 1);
  } finally { s.rm(); }
});

test('restore works without a config file', async () => {
  const s = sandbox();
  try {
    const { a, rendered1 } = await threeStates(s);
    fs.rmSync(s.cfgPath);
    assert.equal(await s.run(['restore', '--latest']), 0);
    assert.equal(fs.readFileSync(a, 'utf8'), rendered1);
  } finally { s.rm(); }
});

test('backup with an unknown subcommand prints usage', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['backup', 'wat']), 1);
    assert.ok(s.out.some((l) => /Usage/.test(l)));
  } finally { s.rm(); }
});
