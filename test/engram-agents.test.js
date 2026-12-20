import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectAgents } from '../src/engram-agents.js';

test('inspects known agents without touching user configuration', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'engram-agents-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const codexDir = path.join(home, '.codex'); fs.mkdirSync(codexDir);
  const codex = path.join(codexDir, 'config.toml');
  fs.writeFileSync(codex, '# keep this\n[mcp_servers.engram]\ncommand = "node"\nargs = ["/tmp/engram-launcher-poc/launch.cjs"]\n\n[other]\nx = 1\n');
  const desired = { command: 'node', args: ['/opt/engram/launch.cjs', '/opt/engram/config.json'] };
  const rows = inspectAgents({ home, env: {}, config: {}, desired });
  assert.deepEqual(rows.map(x => x.name), ['codex', 'claude', 'pi']);
  assert.equal(rows[0].status, 'issue');
  assert.match(rows[0].after, /\[other\]/);
  assert.equal(fs.readFileSync(codex, 'utf8').includes('/tmp/engram-launcher-poc'), true);
  assert.equal(rows[1].status, 'skipped');
  assert.equal(rows[2].status, 'skipped');
});

test('does not offer repair for custom commands or symlinks', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'engram-agents-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.codex'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'config.toml'), '[mcp_servers.engram]\ncommand = "custom"\nargs = []\n');
  const rows = inspectAgents({ home, env: {}, config: {}, desired: { command: 'node', args: ['/x'] } });
  assert.equal(rows[0].status, 'unknown');
});

test('preview only known entries, preserve options and skip missing files', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'frw-agents-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const inspect = () => inspectAgents({home,env:{},config:{values:{host:'user@host',hubHome:'/home/user'},engram:{remoteBinary:'/opt/engram'}},desired:{command:'node',args:['/launch','/config']}});
  assert.equal(inspect()[0].status,'skipped');
  fs.mkdirSync(path.join(home,'.codex'));
  const file=path.join(home,'.codex/config.toml');
  fs.writeFileSync(file,'[mcp_servers.engram]\ncommand = "engram"\nargs = ["mcp"]\ntimeout = 9\n');
  fs.writeFileSync(path.join(home,'.claude.json'),JSON.stringify({mcpServers:{engram:{
    command:'ssh',args:['-T','user@host','exec env ENGRAM_DATA_DIR=/home/user/.engram ENGRAM_CLOUD_AUTOSYNC=0 /opt/engram mcp --tools=agent']
  }}}));
  assert.match(inspect()[0].after,/timeout = 9/);
  assert.equal(JSON.parse(inspect()[1].after).mcpServers.engram.command,'node');
  fs.appendFileSync(file,'broken = [');
  assert.equal(inspect()[0].status,'unknown');
});

test('recognizes a launcher from another FRW installation and flags a missing one', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-agents-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const other = path.join(home, 'other-install', 'src', 'engram-launcher.js');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, '');
  const file = path.join(home, '.claude.json');
  const write = launcher => fs.writeFileSync(file, JSON.stringify({
    mcpServers: { engram: { command: 'node', args: [launcher, path.join(home, 'config.json')] } },
  }));
  const inspect = () => inspectAgents({
    home, env: {}, config: {},
    desired: { command: 'node', args: [path.join(home, 'mine', 'src', 'engram-launcher.js'), path.join(home, 'config.json')] },
  })[1];

  write(other);
  const present = inspect();
  assert.equal(present.status, 'ok');
  assert.match(present.detail, /other installation/);
  assert.equal(present.after, undefined);

  fs.rmSync(other);
  const missing = inspect();
  assert.equal(missing.status, 'issue');
  assert.match(missing.detail, /missing/i);
  assert.match(missing.after, /mine/);
});
