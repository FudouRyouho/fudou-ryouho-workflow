import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveIdentity } from '../src/engram-launcher.js';
import { checkProjects } from '../src/engram-projects.js';

const skill = (name) => fs.readFileSync(new URL(`../modules/${name}`, import.meta.url), 'utf8');

test('a project without identity says how to create it, and a missing engram is not that', () => {
  assert.throws(() => resolveIdentity('.', {}, () => ({ status: 0, stdout: '{}' })), /\.engram\/config\.json.*project_name/);
  assert.throws(() => resolveIdentity('.', {}, () => ({ status: null, error: { code: 'ENOENT' } })), /engram is not in the PATH/);
  const [row] = checkProjects('.', { selector: process.cwd(), env: {}, identity: () => resolveIdentity('.', {}, () => ({ status: 0, stdout: '{}' })) });
  assert.equal(row.status, 'issue');
  assert.match(row.detail, /Engram would refuse.*\.engram\/config\.json/);
});

test('the setup guide creates the identity, covers a second machine and probes what it needs', () => {
  const setup = skill('skill-workflow/setup.md');
  assert.ok(!setup.includes('delete `.git/engram-project-identity.json`'));
  assert.ok(!setup.includes('-maxdepth'), 'the sync listing must reach every file');
  assert.match(setup, /\.engram\/config\.json/);
  assert.match(setup, /\.git\/info\/exclude/);
  assert.match(setup, /Case C/);
  assert.match(setup, /branch -a -v/);
  assert.match(setup, /find .*sync/);
  assert.match(setup, /\.unison-paths 2>&1/);
  assert.match(setup, /uniq -Di/);
});

test('the Unison guide protects the hub, verifies the files and keeps agent secrets out', () => {
  const guide = skill('skill-workflow/unison.md');
  assert.match(guide, /ignored by Git/);
  for (const flag of ['-nocreation', '-noupdate', '-nodeletion']) assert.ok(guide.includes(flag), flag);
  assert.match(guide, /path and size/);
  assert.match(guide, /copies them/);
  for (const os of ['windows', 'linux']) {
    const command = skill(`sync-bare/os/${os}.md`);
    for (const ignore of ["'Name .env'", "'Name .env.*'", 'settings[^/]*', 'worktrees']) assert.ok(command.includes(ignore), `${os}: ${ignore}`);
  }
});

test('no other guide orders deleting the identity file', () => {
  for (const file of ['modules/sync-bare/rules.md', 'docs/migration.md', 'docs/edge-cases.md']) {
    const text = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /delete (`\.git\/engram-project-identity\.json`|that file)/, file);
    assert.match(text, /\.engram\/config\.json/, file);
    assert.match(text, /\.git\/info\/exclude/, file);
  }
});

test('the delivery skill names only flow steps that the CLI has, and no raw delivery command', () => {
  const help = fs.readFileSync(new URL('../src/cli.js', import.meta.url), 'utf8');
  for (const file of ['SKILL.md', 'audit.md', 'cleanup.md', 'stacked.md']) {
    const text = skill('skill-workflow/' + file);
    for (const [, step] of text.matchAll(/fudou-ryouho-workflow flow (\w+)/g)) assert.match(help, new RegExp('flow (?:\\w+\\|)*' + step + '\\b'), step);
    assert.doesNotMatch(text, /git push|git branch -[dD]|push github|gh release create/, file);
  }
});
