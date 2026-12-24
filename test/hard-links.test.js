import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sandbox, vals } from './support/cli-sandbox.js';
import { listSnapshots } from '../src/backup.js';

for (const command of ['sync', 'install', 'uninstall', 'restore']) {
  test(`${command} refuses a hard-linked file before writing anything`, async (t) => {
    const s = sandbox(t);
    for (const name of ['a.md', 'b.md']) s.write(name, `# ${name}\n`);
    assert.equal(await s.run(['install', '--file', s.file('a.md'), '--file', s.file('b.md'), ...vals]), 0, s.text());
    assert.equal(await s.run(['config', 'set', 'host', 'n@h']), 0);
    if (command === 'restore') assert.equal(await s.run(['sync']), 0);
    fs.linkSync(s.file('b.md'), s.file('other.md'));
    const before = [s.read('a.md'), s.read('b.md')];
    const snapshots = listSnapshots(s.data).length;
    assert.equal(await s.run(command === 'restore' ? ['restore', '--latest'] : [command]), 1, s.text());
    assert.match(s.text(), /b\.md has another hard link/);
    assert.deepEqual([s.read('a.md'), s.read('b.md')], before);
    assert.equal(listSnapshots(s.data).length, snapshots);
    assert.equal(fs.statSync(s.file('b.md')).nlink, 2);
  });
}
